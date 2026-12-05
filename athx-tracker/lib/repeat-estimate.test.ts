import { test } from "node:test";
import assert from "node:assert/strict";
import { describedAs, pastEstimate, repeatKey } from "./repeat-estimate.ts";
import type { Meal } from "./domain.ts";
import { REPEAT_KEY } from "./repeat-meal.ts";
import { estimateSchema } from "./validation.ts";

const KEY = repeatKey("2 eggs, toast", "");

let ids = 0;
const meal = (over: Partial<Meal> = {}): Meal => ({
  id: `3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a${String(ids++).padStart(4, "0")}`,
  kind: "meal", athlete: "gators", day: "2026-12-01", time: "08:00",
  name: "Eggs and toast", meal: "Breakfast",
  macros: { calories: 330, protein: 18, carbs: 26, fat: 16, fiber: 2, alcohol: 0 },
  source: "grok", assumptions: "2 large eggs [143 kcal, 13P, 1C, 10F]\n\nToast [187 kcal, 5P, 25C, 6F, 2 fiber]",
  estimator: "average",
  estimatedFrom: { key: KEY, confidence: "medium" },
  ...over,
});

test("case, runs of spaces and a closing full stop are not the food", () => {
  assert.equal(describedAs("  2 Eggs,   toast. "), "2 eggs, toast");
  assert.equal(repeatKey("2 Eggs,\ntoast.", ""), KEY);
  assert.match(KEY, REPEAT_KEY);
});

test("every number, word, comma and their order is the food", () => {
  for (const other of ["3 eggs, toast", "2 eggs toast", "toast, 2 eggs", "2 eggs, toast, butter", "2 egg, toast", "2 eggs, toast, 1.5 tbsp butter"])
    assert.notEqual(repeatKey(other, ""), KEY, other);
  assert.notEqual(repeatKey("chicken, rice", ""), repeatKey("chicken rice", ""));
  assert.notEqual(repeatKey("1.5 cups rice", ""), repeatKey("15 cups rice", ""));
});

test("changing the food notes means no meal estimated before them matches", () => {
  assert.notEqual(repeatKey("2 eggs, toast", "toast is Dave's Killer Bread"), KEY);
  assert.equal(repeatKey("2 eggs, toast", "  notes \n"), repeatKey("2 eggs, toast", "notes"));
});

test("a meal estimated from the same words gives its figures, working and intake back", () => {
  const past = meal({ intake: { sodium: 420, caffeine: 0 } });
  const found = pastEstimate([past], KEY);
  assert.deepEqual(found, {
    estimate: {
      name: "Eggs and toast", calories: 330, protein: 18, carbs: 26, fat: 16, fiber: 2, alcohol: 0,
      assumptions: past.assumptions, confidence: "medium", intake: { sodium: 420, caffeine: 0 },
    },
    provider: "average",
    from: { day: "2026-12-01", name: "Eggs and toast" },
  });
  assert.ok(estimateSchema.safeParse(found?.estimate).success);
});

test("nothing is reused from another description, or from a meal with no key", () => {
  assert.equal(pastEstimate([meal({ estimatedFrom: { key: repeatKey("3 eggs, toast", ""), confidence: "high" } })], KEY), null);
  assert.equal(pastEstimate([meal({ estimatedFrom: undefined })], KEY), null);
  assert.equal(pastEstimate([], KEY), null);
});

test("only figures saved as estimated, unchanged by a reply, and not a low guess are reused", () => {
  assert.equal(pastEstimate([meal({ source: "manual" })], KEY), null, "typed over, resized or slid");
  assert.equal(pastEstimate([meal({ estimatedFrom: { key: KEY, confidence: "medium", replied: true } })], KEY), null);
  assert.equal(pastEstimate([meal({ estimatedFrom: { key: KEY, confidence: "low" } })], KEY), null);
  assert.equal(pastEstimate([meal({ estimatedFrom: { key: KEY, confidence: "high" } })], KEY)?.estimate.confidence, "high");
});

test("the latest meal of those words decides, so a correction is not undone by an older one", () => {
  const older = meal({ day: "2026-11-20", macros: { calories: 300, protein: 18, carbs: 22, fat: 15 } });
  const corrected = meal({ day: "2026-11-28", source: "manual", macros: { calories: 410, protein: 18, carbs: 30, fat: 22 } });
  assert.equal(pastEstimate([older, corrected], KEY), null);
  const fresh = meal({ day: "2026-12-02" });
  assert.equal(pastEstimate([older, corrected, fresh], KEY)?.estimate.calories, 330);
  // Within a day, the later time; a meal with no time is the earliest of its day.
  const evening = meal({ day: "2026-12-02", time: "19:30", source: "manual" });
  assert.equal(pastEstimate([fresh, evening], KEY), null);
  const untimed = meal({ day: "2026-12-02", time: undefined, source: "manual" });
  assert.equal(pastEstimate([untimed, fresh], KEY)?.estimate.calories, 330);
});

test("meals at the same day and time, as one logged for both, must all be reusable and agree", () => {
  const hippos = meal({ athlete: "hippos" });
  assert.equal(pastEstimate([meal(), hippos], KEY)?.estimate.calories, 330);
  assert.equal(pastEstimate([meal(), { ...hippos, source: "manual" }], KEY), null);
  assert.equal(pastEstimate([meal(), { ...hippos, macros: { ...hippos.macros, calories: 331 } }], KEY), null);
});

test("an older meal without fiber, ethanol, intake or an estimator still reads", () => {
  const bare = meal({ macros: { calories: 330, protein: 18, carbs: 26, fat: 16 }, estimator: undefined });
  const found = pastEstimate([bare], KEY);
  assert.deepEqual(found?.estimate, {
    name: "Eggs and toast", calories: 330, protein: 18, carbs: 26, fat: 16,
    assumptions: bare.assumptions, confidence: "medium",
  });
  assert.equal(found && "provider" in found, false);
});
