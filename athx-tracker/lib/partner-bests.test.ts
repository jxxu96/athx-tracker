import { test } from "node:test";
import assert from "node:assert/strict";
import { markAsked, markSavedHere, partnerBestLine, partnerNews, readSeen, withMine } from "./partner-bests.ts";
import type { NewBest, SharedBest } from "./bests.ts";

const best = (name: string, kg: number, reps: number, athlete: NewBest["athlete"] = "hippos"): NewBest => ({
  athlete, name, kind: "heaviest", kg, reps, previous: { kg: kg - 5, reps },
});
const session = (id: string, bests: NewBest[]): SharedBest => ({
  id, athlete: bests[0].athlete, createdAt: "2026-09-01T10:00:00.000Z", bests,
});

test("a phone is told of sessions saved elsewhere, by athlete, each lift once at its heaviest", () => {
  const found = [
    session("a", [best("Deadlift", 100, 3)]),
    session("b", [best("Back squat", 80, 5, "gators")]),
    session("c", [best("Deadlift", 105, 1), best("Bench press", 50, 5)]),
    session("d", [best("Deadlift", 102.5, 3)]),
  ];
  assert.deepEqual(partnerNews(found, []), [
    { athlete: "hippos", bests: [best("Deadlift", 105, 1), best("Bench press", 50, 5)] },
    { athlete: "gators", bests: [best("Back squat", 80, 5, "gators")] },
  ]);
  // Saved on this phone, it was told when it saved.
  assert.deepEqual(partnerNews(found, ["b", "c"]), [
    { athlete: "hippos", bests: [best("Deadlift", 102.5, 3)] },
  ]);
  assert.deepEqual(partnerNews([], []), []);
});

test("the popup's line is the lift, then the weight and reps", () => {
  assert.equal(partnerBestLine(best("Deadlift", 140, 3), "kg"), "Deadlift, 140 kg × 3");
});

test("the sessions saved here keep the newest, without repeats", () => {
  const seen = withMine({ since: null, mine: ["a", "b"] }, ["a", "c"]);
  assert.deepEqual(seen.mine, ["b", "a", "c"]);
  const many = withMine({ since: null, mine: [] }, Array.from({ length: 250 }, (_, index) => String(index)));
  assert.equal(many.mine.length, 200);
  assert.equal(many.mine.at(-1), "249");
});

test("what a phone has seen is kept in its storage, and anything unreadable starts afresh", () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
  try {
    assert.deepEqual(readSeen(), { since: null, mine: [] });
    markSavedHere(["w1"]);
    markAsked("2026-09-01T10:00:00.000Z");
    markSavedHere([]);
    assert.deepEqual(readSeen(), { since: "2026-09-01T10:00:00.000Z", mine: ["w1"] });
    store.set("athx-partner-bests", "{not json");
    assert.deepEqual(readSeen(), { since: null, mine: [] });
    store.set("athx-partner-bests", JSON.stringify({ since: 5, mine: ["x", 3] }));
    assert.deepEqual(readSeen(), { since: null, mine: ["x"] });
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
