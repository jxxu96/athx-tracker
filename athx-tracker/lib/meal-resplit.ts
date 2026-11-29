import { ATHLETES, type Meal } from "./domain.ts";
import type { MealDraftIds } from "./meal-fanout.ts";
import { WHOLE_DISH, type Eater } from "./meal-dishes.ts";

/*
 * Splitting a meal by dish after it was saved. The meal being edited becomes
 * its athlete's share. The other athlete's share goes on their copy of the
 * meal, saved with it for both, or on a new meal when they have none. Whoever
 * ends up with no share of anything has their saved meal removed, so nothing
 * is counted twice.
 */

/** Which of the other athlete's saved meals the split overwrites, kept with the edit's draft. */
export type Resplit = { copyId: string | null };

const other = (athlete: Eater): Eater => (athlete === "hippos" ? "gators" : "hippos");

/** A resplit kept in a draft, or null for an edit that was not split or a damaged one. */
export function resplitOf(value: unknown): Resplit | null {
  if (!value || typeof value !== "object") return null;
  const copyId = (value as { copyId?: unknown }).copyId;
  if (copyId === null) return { copyId: null };
  return typeof copyId === "string" && copyId ? { copyId } : null;
}

/**
 * Why a saved meal cannot be split by dish, or "" when it can. A meal still
 * waiting for its background estimate has no figures to split yet. One that
 * already holds part of a dish has only that part's figures, so estimating
 * its dish again would bring back the whole dish and count it twice.
 */
export function resplitBlock(meal: Pick<Meal, "source" | "assumptions">): string {
  if (meal.source === "queued") return "Split by dish once its background estimate is in.";
  if (meal.assumptions.split("\n").some((line) => line.startsWith(WHOLE_DISH)))
    return "This meal is already part of a split meal. To change the shares, delete both meals and log it again.";
  return "";
}

const figure = (value: number | undefined) => value ?? 0;

/**
 * The other athlete's copy of a meal saved for both: the same day, time,
 * sitting and name, and every figure the same. Logging for both, and a
 * background estimate for both, save the two that way. A meal either of you
 * logged on your own, or a copy edited since, does not match, so the split
 * gives the other athlete a new meal instead.
 */
export function sharedCopy(meal: Meal, meals: readonly Meal[]): Meal | null {
  return meals.find((candidate) =>
    candidate.id !== meal.id &&
    candidate.athlete === other(meal.athlete) &&
    candidate.day === meal.day &&
    (candidate.time ?? "") === (meal.time ?? "") &&
    candidate.meal === meal.meal &&
    candidate.name === meal.name &&
    candidate.macros.calories === meal.macros.calories &&
    candidate.macros.protein === meal.macros.protein &&
    candidate.macros.carbs === meal.macros.carbs &&
    candidate.macros.fat === meal.macros.fat &&
    figure(candidate.macros.fiber) === figure(meal.macros.fiber) &&
    figure(candidate.macros.alcohol) === figure(meal.macros.alcohol),
  ) ?? null;
}

/**
 * The ids the split writes: the edited meal's own for its athlete, the copy's
 * for the other, or the draft's new id when there is no copy. Fixed for the
 * life of the draft, so a retry overwrites what landed instead of adding to it.
 */
export function resplitIds(editing: Pick<Meal, "id" | "athlete">, resplit: Resplit, fresh: MealDraftIds): MealDraftIds {
  return {
    ...fresh,
    ...(resplit.copyId ? { [other(editing.athlete)]: resplit.copyId } : {}),
    [editing.athlete]: editing.id,
  };
}

/** The saved meals left with no share once the split is saved: the edited meal or the copy. */
export function resplitRemovals(
  editing: Pick<Meal, "id" | "athlete">,
  resplit: Resplit,
  shares: readonly Pick<Meal, "athlete">[],
): string[] {
  const saved = [
    { id: editing.id, athlete: editing.athlete },
    ...(resplit.copyId ? [{ id: resplit.copyId, athlete: other(editing.athlete) }] : []),
  ];
  return saved.filter((meal) => !shares.some((share) => share.athlete === meal.athlete)).map((meal) => meal.id);
}

/** What saving does to the meals already logged, said under the dishes. */
export function resplitNote(editing: Pick<Meal, "athlete">, resplit: Resplit) {
  const mine = ATHLETES[editing.athlete].name;
  const theirs = ATHLETES[other(editing.athlete)].name;
  return resplit.copyId
    ? `Saving puts ${mine}' share on this meal and ${theirs}' share on ${theirs}' copy of it, logged with the same day, time, sitting, name and figures. A meal whose athlete has no share of any dish is deleted.`
    : `${theirs} has no copy of this meal with the same day, time, sitting, name and figures, so saving adds ${theirs}' share as a new meal. If ${mine} has no share of any dish, this meal is deleted.`;
}
