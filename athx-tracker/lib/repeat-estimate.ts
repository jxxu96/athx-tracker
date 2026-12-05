import { createHash } from "node:crypto";
import type { Estimator, Meal } from "./domain.ts";
import type { MealEstimate } from "./estimate-conversation.ts";
import { intakeOf } from "./intake.ts";
import type { ReusedFrom } from "./repeat-meal.ts";

/*
 * A meal described exactly as one already logged reuses that meal's figures
 * instead of asking the estimators again. Only exactly: two descriptions
 * that look alike can be different food ("2 eggs, toast" and "3 eggs,
 * toast", "chicken, rice" and "chicken rice"), and nothing here tries to
 * tell which near misses are safe. Server-side, as it reads the journal.
 */

/** Raised when what goes into a key changes, so no older key matches. */
const KEY_VERSION = 1;

/**
 * Case, runs of spaces and a closing full stop are not the food. Everything
 * else is: every number, unit, word and comma, in the order written.
 */
export function describedAs(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!。]+$/u, "")
    .trim();
}

/**
 * The key of a whole meal estimated from these words alone. The food notes
 * are part of it, since they say what a word means ("yogurt" is Fage 0%):
 * once they change, no meal estimated before matches.
 */
export function repeatKey(description: string, foodNotes: string) {
  return createHash("sha256")
    .update(JSON.stringify([KEY_VERSION, describedAs(description), foodNotes.trim()]))
    .digest("hex")
    .slice(0, 32);
}

export type PastEstimate = {
  estimate: MealEstimate;
  provider?: Estimator;
  from: ReusedFrom;
};

const FIGURES = ["calories", "protein", "carbs", "fat", "fiber", "alcohol"] as const;

/**
 * Saved as the estimate gave it, no reply changed it, and it was not a
 * guess at a product nobody found. Typing over a figure, resizing the meal
 * and sliding an item or an ingredient all save a meal as "manual".
 */
function reusable(meal: Meal) {
  const from = meal.estimatedFrom;
  return meal.source === "grok" && from !== undefined && !from.replied && from.confidence !== "low";
}

function sameFigures(a: Meal, b: Meal) {
  return FIGURES.every((key) => (a.macros[key] ?? 0) === (b.macros[key] ?? 0));
}

/**
 * The figures to reuse for these words, from the latest meal logged with
 * them, or null. The latest decides: once a reply or an edit changed the
 * figures for these words, an older meal's are not trusted either, until a
 * fresh estimate is saved after it. Meals at the same day and time, such as
 * a meal logged for both of you, must all be reusable and agree.
 */
export function pastEstimate(meals: readonly Meal[], key: string): PastEstimate | null {
  const keyed = meals.filter((meal) => meal.kind === "meal" && meal.estimatedFrom?.key === key);
  if (!keyed.length) return null;
  const when = (meal: Meal) => `${meal.day} ${meal.time ?? ""}`;
  const last = keyed.map(when).sort().at(-1);
  const latest = keyed.filter((meal) => when(meal) === last);
  const [meal] = latest;
  if (!latest.every(reusable) || !latest.every((other) => sameFigures(meal, other))) return null;
  const { calories, protein, carbs, fat, fiber, alcohol } = meal.macros;
  const intake = intakeOf(meal.intake);
  return {
    estimate: {
      name: meal.name,
      calories,
      protein,
      carbs,
      fat,
      ...(fiber !== undefined ? { fiber } : {}),
      ...(alcohol !== undefined ? { alcohol } : {}),
      assumptions: meal.assumptions,
      confidence: meal.estimatedFrom!.confidence,
      ...(intake ? { intake } : {}),
    },
    ...(meal.estimator ? { provider: meal.estimator } : {}),
    from: { day: meal.day, name: meal.name },
  };
}
