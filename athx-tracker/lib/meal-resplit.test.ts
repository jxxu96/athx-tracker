import { test } from "node:test";
import assert from "node:assert/strict";
import type { Meal } from "./domain.ts";
import { fanOutMeal } from "./meal-fanout.ts";
import { emptyDish, readDishes, splitMeal, type DishDraft } from "./meal-dishes.ts";
import {
  resplitBlock,
  resplitIds,
  resplitNote,
  resplitOf,
  resplitRemovals,
  sharedCopy,
} from "./meal-resplit.ts";

const ids = {
  hippos: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  gators: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
};
const fresh = {
  hippos: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  gators: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

/** The two meals logging for both saves, the same in all but id and athlete. */
const [hippos, gators] = fanOutMeal({
  loggingFor: "both",
  editing: null,
  draft: {
    kind: "meal", day: "2026-11-28", time: "19:30", name: "Pizza and salad", meal: "Dinner",
    macros: { calories: 1300, protein: 48, carbs: 116, fat: 64, fiber: 10, alcohol: 0 },
    source: "grok", assumptions: "Pizza, 12 inch [880 kcal]\nCaesar salad [420 kcal]", estimator: "codex",
  },
  ids,
});

function changed(meal: Meal, over: Partial<Meal>): Meal {
  return { ...meal, ...over, macros: { ...meal.macros, ...over.macros } };
}

test("the other athlete's copy is the meal saved with it for both", () => {
  assert.equal(sharedCopy(gators, [hippos, gators])?.id, ids.hippos);
  assert.equal(sharedCopy(hippos, [hippos, gators])?.id, ids.gators);
  // Missing fiber or ethanol reads as none.
  const older = changed(hippos, {});
  delete older.macros.fiber;
  delete older.macros.alcohol;
  assert.equal(sharedCopy(changed(gators, { macros: { ...gators.macros, fiber: 0 } }), [older])?.id, ids.hippos);
  assert.equal(sharedCopy(gators, [older]), null, "10 g of fiber is not none");
  // The assumptions are not compared: a corrected note still matches.
  assert.equal(sharedCopy(gators, [changed(hippos, { assumptions: "Edited" })])?.id, ids.hippos);
});

test("a meal that differs in when, what or how much is not the copy", () => {
  for (const over of [
    { day: "2026-11-27" },
    { time: "19:45" as const },
    { meal: "Lunch" as const },
    { name: "Pizza" },
    { macros: { ...hippos.macros, calories: 1301 } },
    { macros: { ...hippos.macros, protein: 47 } },
    { macros: { ...hippos.macros, fiber: 9 } },
    { macros: { ...hippos.macros, alcohol: 14 } },
  ]) {
    assert.equal(sharedCopy(gators, [changed(hippos, over)]), null, JSON.stringify(over));
  }
  const untimed = changed(hippos, {});
  delete untimed.time;
  assert.equal(sharedCopy(gators, [untimed]), null);
  // The same athlete's own meal, or the meal itself, is never the copy.
  assert.equal(sharedCopy(gators, [gators, changed(gators, { id: "other" })]), null);
});

test("the split writes over the edited meal and the copy, or a new meal for the other", () => {
  assert.deepEqual(resplitIds(gators, { copyId: ids.hippos }, fresh), { hippos: ids.hippos, gators: ids.gators });
  assert.deepEqual(resplitIds(gators, { copyId: null }, fresh), { hippos: fresh.hippos, gators: ids.gators });
  assert.deepEqual(resplitIds(hippos, { copyId: null }, fresh), { hippos: ids.hippos, gators: fresh.gators });
});

test("whoever is left with no share has their saved meal deleted", () => {
  const both = [{ athlete: "hippos" as const }, { athlete: "gators" as const }];
  assert.deepEqual(resplitRemovals(gators, { copyId: ids.hippos }, both), []);
  assert.deepEqual(resplitRemovals(gators, { copyId: ids.hippos }, [{ athlete: "gators" }]), [ids.hippos]);
  assert.deepEqual(resplitRemovals(gators, { copyId: ids.hippos }, [{ athlete: "hippos" }]), [ids.gators]);
  // No copy: only the edited meal can be left behind, and a new meal is never deleted.
  assert.deepEqual(resplitRemovals(gators, { copyId: null }, [{ athlete: "gators" }]), []);
  assert.deepEqual(resplitRemovals(gators, { copyId: null }, [{ athlete: "hippos" }]), [ids.gators]);
});

test("splitting a saved meal for both lands each share on its own meal", () => {
  const dish = (over: Partial<DishDraft>): DishDraft => ({ ...emptyDish(over.name ?? "d"), ...over });
  const read = readDishes([
    dish({ name: "Pizza, 12 inch", calories: "880", protein: "36", carbs: "100", fat: "30", fiber: "6", share: { hippos: "40", gators: "60" } }),
    dish({ name: "Caesar salad", calories: "420", protein: "12", carbs: "16", fat: "34", fiber: "4", share: { hippos: "100", gators: "0" } }),
  ]);
  assert.ok(read.ok);
  const resplit = { copyId: sharedCopy(gators, [hippos, gators])?.id ?? null };
  const split = splitMeal({
    eaters: ["hippos", "gators"],
    meal: { kind: "meal", day: gators.day, time: gators.time, meal: gators.meal },
    name: gators.name,
    dishes: read.dishes,
    ids: resplitIds(gators, resplit, fresh),
  });
  assert.ok(split.ok);
  assert.deepEqual(
    split.meals.map((meal) => [meal.athlete, meal.id, meal.macros.calories]),
    [["hippos", ids.hippos, 772], ["gators", ids.gators, 528]],
  );
  assert.deepEqual(resplitRemovals(gators, resplit, split.meals), []);
});

test("a saved meal still waiting, or already part of a dish, is not split again", () => {
  assert.equal(resplitBlock(gators), "");
  assert.match(resplitBlock({ source: "queued", assumptions: "Pizza and salad" }), /background estimate/);
  assert.match(
    resplitBlock({
      source: "grok",
      assumptions: "40% of Pizza [352 kcal, 14P, 40C, 12F]\nThe whole dish [880 kcal, 36P, 100C, 30F]",
    }),
    /already part of a split meal/,
  );
  // All of every dish is a whole meal, and can be split.
  assert.equal(resplitBlock({ source: "grok", assumptions: "100% of Tiramisu [490 kcal, 8P, 45C, 30F]" }), "");
  // Only the line the split writes counts, not the words elsewhere.
  assert.equal(resplitBlock({ source: "manual", assumptions: "Ate the whole dish [no sharing]" }), "");
});

test("the note says where each share goes", () => {
  assert.match(resplitNote(gators, { copyId: ids.hippos }), /^Saving puts Gators' share on this meal and Hippos' share on Hippos' copy/);
  assert.match(resplitNote(gators, { copyId: null }), /^Hippos has no copy of this meal .* adds Hippos' share as a new meal\. If Gators has no share/);
});

test("a resplit is read back from a draft, and anything else is not one", () => {
  assert.deepEqual(resplitOf({ copyId: ids.hippos }), { copyId: ids.hippos });
  assert.deepEqual(resplitOf({ copyId: null }), { copyId: null });
  for (const value of [undefined, null, "x", {}, { copyId: "" }, { copyId: 4 }]) assert.equal(resplitOf(value), null);
});
