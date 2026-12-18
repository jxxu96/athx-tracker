import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bodyweight, FeatureRequest, Meal, RecordItem } from "./domain.ts";
import {
  OUTBOX_KEY,
  applyOutbox,
  changesWaiting,
  enqueueChange,
  enqueueDelete,
  enqueuePhotos,
  enqueueSave,
  photosWaitingFor,
  readOutbox,
  refuse,
  refusePhotos,
  retryable,
  settle,
  withdrawSave,
  writeOutbox,
} from "./outbox.ts";

const weigh = (id: string, kg: number, day = "2026-03-01"): Bodyweight => ({
  id, kind: "bodyweight", athlete: "gators", day, kg,
});

const queued = (id: string, photoSet?: string): Meal => ({
  id, kind: "meal", athlete: "hippos", day: "2026-03-01", name: "Meal from photos", meal: "Lunch",
  macros: { calories: 0, protein: 0, carbs: 0, fat: 0 }, source: "queued", assumptions: "",
  ...(photoSet ? { photoSet } : {}),
});

function memory() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), data };
}

test("the latest version of a record replaces what was waiting for it, in order", () => {
  let entries = enqueueSave([], weigh("a", 80));
  entries = enqueueSave(entries, weigh("b", 70));
  entries = enqueueSave(entries, weigh("a", 81));
  assert.deepEqual(entries.map((entry) => entry.seq), [2, 3]);
  assert.equal(entries[1].op === "save" && (entries[1].record as Bodyweight).kg, 81);
  entries = enqueueDelete(entries, "b");
  assert.deepEqual(entries.map((entry) => entry.op), ["save", "delete"]);
});

test("the phone shows the server's journal with what is still waiting", () => {
  const server: RecordItem[] = [weigh("a", 80), weigh("b", 70)];
  const entries = enqueueDelete(enqueueSave(enqueueSave([], weigh("a", 82)), weigh("c", 60)), "b");
  const shown = applyOutbox(server, entries) as Bodyweight[];
  assert.deepEqual(shown.map((record) => [record.id, record.kg]).sort(), [["a", 82], ["c", 60]]);
});

test("a sent entry is settled by its own number, so a newer edit keeps waiting", () => {
  const first = enqueueSave([], weigh("a", 80));
  const edited = enqueueSave(first, weigh("a", 81));
  // The first send answers after the edit arrived: the edit is still to send.
  assert.equal(settle(edited, first[0].seq).length, 1);
  assert.equal(settle(edited, edited[0].seq).length, 0);
  assert.equal(refuse(edited, edited[0].seq, "Check the entry")[0].error, "Check the entry");
});

test("the outbox survives a reload, and a phone that will not store it says so", () => {
  const store = memory();
  assert.equal(writeOutbox(enqueueSave([], weigh("a", 80)), store), true);
  assert.equal(readOutbox(store).length, 1);
  store.data.set(OUTBOX_KEY, "not json");
  assert.deepEqual(readOutbox(store), []);
  assert.equal(writeOutbox([], null), false);
  const refusing = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.equal(writeOutbox([], refusing), false);
});

test("no answer, the server failing or a lapsed sign-in is worth retrying; a refusal is not", () => {
  assert.equal(retryable(new TypeError("Failed to fetch")), true);
  assert.equal(retryable(Object.assign(new Error("x"), { status: 502 })), true);
  assert.equal(retryable(Object.assign(new Error("x"), { status: 401 })), true);
  assert.equal(retryable(Object.assign(new Error("x"), { status: 400 })), false);
  assert.equal(retryable(Object.assign(new Error("x"), { status: 413 })), false);
});

test("a meal's photos wait ahead of it, and are not an entry of their own to show or count", () => {
  let entries = enqueuePhotos([], "set", ["h", "g"]);
  entries = enqueueSave(entries, queued("h", "set"));
  entries = enqueueSave(entries, queued("g", "set"));
  assert.deepEqual(entries.map((entry) => entry.op), ["photos", "save", "save"]);
  assert.equal(photosWaitingFor(entries, queued("h", "set"))?.seq, 1);
  assert.equal(photosWaitingFor(entries, queued("x", "other")), undefined);
  assert.equal(photosWaitingFor(entries, weigh("a", 80)), undefined);
  assert.deepEqual(applyOutbox([], entries).map((record) => record.id), ["g", "h"]);
  assert.deepEqual(changesWaiting(entries).map((entry) => entry.seq), [2, 3]);
  // Sent, they no longer hold the meals back.
  assert.equal(photosWaitingFor(settle(entries, 1), queued("h", "set")), undefined);
});

test("photos turned down go, and the meals that point to them wait for an edit or a delete", () => {
  let entries = enqueuePhotos([], "set", ["h"]);
  entries = enqueueSave(entries, queued("h", "set"));
  entries = enqueueSave(entries, queued("other"));
  const refused = refusePhotos(entries, "set", "Each photo must be a JPEG");
  assert.deepEqual(refused.map((entry) => entry.op), ["save", "save"]);
  assert.equal(refused[0].error, "Its photos were turned down: Each photo must be a JPEG");
  assert.equal(refused[1].error, undefined);
});

test("a save taken back out puts back the version that waited before it", () => {
  const earlier = enqueueSave([], queued("h"));
  const behind = enqueueSave(enqueuePhotos(earlier, "set", ["h"]), queued("h", "set"));
  assert.deepEqual(withdrawSave(behind, "h", earlier[0]), [behind[0], earlier[0]].sort((a, b) => a.seq - b.seq));
  assert.deepEqual(withdrawSave(behind, "h").map((entry) => entry.op), ["photos"]);
});

const idea = (id: string, text: string, done?: true): FeatureRequest => ({
  id, kind: "request", athlete: "team", day: "2026-03-01", text, ...(done ? { done } : {}),
});

test("a request's change waits as only what changed, joined with one already waiting", () => {
  let entries = enqueueChange([], "r", { text: "New wording" });
  entries = enqueueChange(entries, "r", { done: true });
  assert.deepEqual(entries, [{ seq: 2, op: "change", id: "r", change: { text: "New wording", done: true } }]);
  assert.equal(changesWaiting(entries).length, 1);
  // Applied to the request as this phone last had it, leaving the rest alone.
  assert.deepEqual(applyOutbox([idea("r", "Old"), weigh("w", 80)], entries), [
    idea("r", "New wording", true),
    weigh("w", 80),
  ]);
  // Gone from the journal meanwhile: nothing to apply it to, and nothing brought back.
  assert.deepEqual(applyOutbox([weigh("w", 80)], entries), [weigh("w", 80)]);
});

test("a change to a request still waiting to be saved whole goes into that save", () => {
  const entries = enqueueChange(enqueueSave([], idea("r", "Typed offline")), "r", { done: true });
  assert.deepEqual(entries, [{ seq: 2, op: "save", record: idea("r", "Typed offline", true) }]);
});

test("a change never undoes a waiting delete, nor touches a waiting save that is not a request", () => {
  const deleting = enqueueDelete([], "r");
  assert.equal(enqueueChange(deleting, "r", { text: "x" }), deleting);
  const saving = enqueueSave([], weigh("w", 80));
  assert.equal(enqueueChange(saving, "w", { done: true }), saving);
  // And a delete replaces a waiting change, as it does a save.
  assert.deepEqual(enqueueDelete(enqueueChange([], "r", { text: "x" }), "r"), [{ seq: 2, op: "delete", id: "r" }]);
});
