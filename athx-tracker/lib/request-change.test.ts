import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeatureRequest } from "./domain.ts";
import { applyRequestChange, mergeRequestChanges } from "./request-change.ts";

const idea: FeatureRequest = {
  id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234", kind: "request", athlete: "team",
  day: "2026-12-01", time: "08:15", text: "Dark mode toggel",
};

test("new wording leaves the day, the time and Done as they stand", () => {
  const done = { ...idea, done: true as const };
  assert.deepEqual(applyRequestChange(done, { text: "Dark mode toggle" }), { ...done, text: "Dark mode toggle" });
  assert.deepEqual(applyRequestChange(idea, { text: "Dark mode toggle" }), { ...idea, text: "Dark mode toggle" });
});

test("Done leaves the wording as it stands, and Reopen takes Done away rather than storing false", () => {
  const edited = { ...idea, text: "Changed on the other phone" };
  const done = applyRequestChange(edited, { done: true });
  assert.deepEqual(done, { ...edited, done: true });
  const reopened = applyRequestChange(done, { done: false });
  assert.deepEqual(reopened, edited);
  assert.equal("done" in reopened, false);
});

test("the record changed is a copy", () => {
  const done = { ...idea, done: true as const };
  applyRequestChange(done, { done: false, text: "x" });
  assert.equal(done.done, true);
  assert.equal(done.text, "Dark mode toggel");
});

test("two waiting changes are one, the later winning field by field", () => {
  assert.deepEqual(mergeRequestChanges({ text: "a" }, { done: true }), { text: "a", done: true });
  assert.deepEqual(mergeRequestChanges({ text: "a", done: true }, { text: "b" }), { text: "b", done: true });
  assert.deepEqual(mergeRequestChanges({ done: true }, { done: false }), { done: false });
  assert.deepEqual(Object.keys(mergeRequestChanges({ text: "a" }, {})), ["text"]);
});
