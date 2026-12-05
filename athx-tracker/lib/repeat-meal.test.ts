import { test } from "node:test";
import assert from "node:assert/strict";
import { REPEAT_KEY_HEADER, estimatedFrom, repeatHeldOf, repeatKeyOf } from "./repeat-meal.ts";

const KEY = "0123456789abcdef0123456789abcdef";

test("an estimate's key is read from its header, and nothing else counts as one", () => {
  assert.equal(repeatKeyOf(new Headers({ [REPEAT_KEY_HEADER]: KEY })), KEY);
  assert.equal(repeatKeyOf(new Headers()), null);
  assert.equal(repeatKeyOf(new Headers({ [REPEAT_KEY_HEADER]: "not-a-key" })), null);
  assert.equal(repeatKeyOf(new Headers({ [REPEAT_KEY_HEADER]: KEY.toUpperCase() })), null);
});

test("a draft, or a saved meal opened to edit, gives back what was held", () => {
  assert.deepEqual(
    repeatHeldOf({ key: KEY, confidence: "high", from: { day: "2026-12-01", name: "Oats" } }),
    { key: KEY, confidence: "high", from: { day: "2026-12-01", name: "Oats" } },
  );
  assert.deepEqual(repeatHeldOf({ key: KEY, confidence: "medium", replied: true }), { key: KEY, confidence: "medium", replied: true });
  // A draft from before this, or one that does not read, holds nothing.
  for (const value of [undefined, null, "x", { key: KEY }, { key: "short", confidence: "high" }, { key: KEY, confidence: "sure" }])
    assert.equal(repeatHeldOf(value), null);
  assert.deepEqual(repeatHeldOf({ key: KEY, confidence: "low", from: { day: "yesterday", name: "Oats" } }), { key: KEY, confidence: "low" });
});

test("a saved meal keeps the key, the form's confidence, and whether a reply changed it", () => {
  assert.equal(estimatedFrom(null, "high"), undefined);
  const held = { key: KEY, confidence: "medium" as const, from: { day: "2026-12-01", name: "Oats" } };
  assert.deepEqual(estimatedFrom(held, "high"), { key: KEY, confidence: "high" });
  // A saved meal opened to edit shows no confidence of its own.
  assert.deepEqual(estimatedFrom(held, null), { key: KEY, confidence: "medium" });
  assert.deepEqual(estimatedFrom({ ...held, replied: true }, "medium"), { key: KEY, confidence: "medium", replied: true });
});
