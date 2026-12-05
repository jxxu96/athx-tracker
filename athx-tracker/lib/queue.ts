import { database, runtime, storedFoodNotes } from "./server";
import { estimatePrompt } from "./estimate-conversation";
import { estimateSchema } from "./validation";
import { type Estimator, type Meal } from "./domain";
import { namedEstimator } from "./estimate-stream";
import { PHOTO_ONLY_DESCRIPTION, type MealPhoto } from "./meal-photos";
import { heldPhotos, releasePhotos, sweepPhotos } from "./queued-photos";
import { readMealsEstimatedFrom } from "./journal";
import { pastEstimate, repeatKey } from "./repeat-estimate";
import {
  RETRY_MAX_MS,
  RETRY_MIN_MS,
  byDescription,
  fillQueuedMeal,
  nextRetryDelay,
  type DrainOutcome,
} from "./queue-rules";

/**
 * Meals saved while the estimator could not answer are stored with source
 * "queued" and the description kept in assumptions. No separate table: the
 * queue is just those meals, so nothing can drift out of step with the journal.
 * Only their photos, when they have any, wait apart, in `lib/queued-photos.ts`.
 *
 * This is the reliable half of estimating. Nobody is waiting on it, so it can
 * afford a budget the interactive path cannot, and it holds the description
 * until an estimate actually arrives rather than asking anyone to retype it.
 */
/** No browser deadline here, so a slow CLI is merely slow, not a failure. */
const QUEUE_BUDGET_MS = 210_000;

async function estimate(description: string, notes: string, images: MealPhoto[] = []) {
  const config = runtime();
  if (!config.GROK_GATEWAY_URL || !config.GROK_GATEWAY_TOKEN) return null;
  const response = await fetch(config.GROK_GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.GROK_GATEWAY_TOKEN}`,
    },
    body: JSON.stringify({
      // Photos can be all there is, as on the form.
      description: estimatePrompt(description.trim() || PHOTO_ONLY_DESCRIPTION, undefined, notes),
      budgetMs: QUEUE_BUDGET_MS,
      ...(images.length ? { images } : {}),
    }),
    signal: AbortSignal.timeout(QUEUE_BUDGET_MS + 15_000),
  });
  if (!response.ok) return null;
  // An estimator from before photos estimates the words alone. One that took
  // them says how many, and the meal waits for one that does.
  if (images.length && response.headers.get("x-athx-photos") !== String(images.length)) return null;
  const estimate = estimateSchema.parse(await response.json());
  const provider = namedEstimator(response.headers.get("x-athx-provider"));
  return provider ? { ...estimate, estimator: provider satisfies Estimator } : estimate;
}

function queuedMeals(): Meal[] {
  const rows = database()
    .prepare("SELECT payload FROM records WHERE kind = 'meal'")
    .all() as { payload: string }[];
  return rows
    .map((row) => JSON.parse(row.payload) as Meal)
    .filter((meal) => meal.source === "queued");
}

async function drainOnce() {
  const swept = sweepPhotos(database());
  if (swept) console.log(`[queue] deleted ${swept} set(s) of photos no meal took`);
  const pending = queuedMeals();
  if (pending.length === 0) return { filled: 0, waiting: 0 };

  let filled = 0;
  for (const meals of byDescription(pending)) {
    const [first] = meals;
    const images = first.photoSet ? heldPhotos(database(), first.photoSet) : [];
    // Its photos are gone, which only a meal that waited on the phone for
    // over a day can find. Its words, if it has any, are estimated alone;
    // with none, it waits, to be typed in or deleted.
    if (!images && first.assumptions.trim().length < 3) {
      console.log(`[queue] a meal's photos are gone and it has no words to estimate`);
      continue;
    }
    const notes = storedFoodNotes();
    // Words alone, as the form keys them: a meal saved with photos is not,
    // even once they are gone. One logged before with exactly these words
    // fills it without asking anyone (`lib/repeat-estimate.ts`).
    const key = first.photoSet || first.assumptions.trim().length < 3 ? null : repeatKey(first.assumptions.trim(), notes);
    const past = key ? pastEstimate(readMealsEstimatedFrom(key), key) : null;
    const reused = past ? estimateSchema.safeParse(past.estimate) : null;
    const result = reused?.success
      ? { ...reused.data, ...(past?.provider ? { estimator: past.provider } : {}) }
      : await estimate(first.assumptions, notes, images ?? []).catch(() => null);
    // Still failing: stop rather than burn through the rest and fail each.
    if (!result) break;

    const write = database().prepare("UPDATE records SET payload = ? WHERE id = ?");
    const from = key ? { key, confidence: result.confidence } : undefined;
    for (const meal of meals) write.run(JSON.stringify(fillQueuedMeal(meal, result, from)), meal.id);
    if (first.photoSet) releasePhotos(database(), first.photoSet);
    filled += meals.length;
  }

  const waiting = pending.length - filled;
  if (filled) console.log(`[queue] filled ${filled} queued meal(s)`);
  if (waiting) console.log(`[queue] ${waiting} meal(s) still waiting`);
  return { filled, waiting };
}

// Next reloads modules in development, so register can run again and leave a
// second loop behind, each draining the same queue and spending estimates
// twice. Held on globalThis for the same reason the database handle is. The
// drain in progress is held there too: the timer and a meal just queued must
// not both estimate the same meal.
const cache = globalThis as unknown as {
  athxQueueStarted?: boolean;
  athxQueueDrain?: Promise<Exclude<DrainOutcome, "failed">>;
  athxQueueAgain?: boolean;
  athxQueueKick?: ReturnType<typeof setTimeout>;
};

/**
 * One drain at a time. Asked while one runs, it runs once more after, so a
 * meal queued mid-drain is not left for the timer.
 */
export function drainQueue() {
  if (cache.athxQueueDrain) {
    cache.athxQueueAgain = true;
    return cache.athxQueueDrain;
  }
  cache.athxQueueDrain = (async () => {
    try {
      let outcome;
      do {
        cache.athxQueueAgain = false;
        outcome = await drainOnce();
      } while (cache.athxQueueAgain);
      return outcome;
    } finally {
      cache.athxQueueDrain = undefined;
    }
  })();
  return cache.athxQueueDrain;
}

/**
 * Long enough for a meal saved for both athletes to land both records, which
 * are sent one after the other, so the drain sees them together.
 */
const KICK_DELAY_MS = 5000;

/**
 * A meal was just queued: estimate it now rather than at the timer's next
 * turn, which can be minutes away. Kicks close together are one drain.
 */
export function kickQueue() {
  if (cache.athxQueueKick) return;
  cache.athxQueueKick = setTimeout(() => {
    cache.athxQueueKick = undefined;
    drainQueue().catch((error) => console.error(`[queue] drain failed: ${(error as Error).message}`));
  }, KICK_DELAY_MS);
  cache.athxQueueKick.unref?.();
}

/** One loop per container, started from instrumentation. */
export function startQueueWorker() {
  if (cache.athxQueueStarted) return;
  cache.athxQueueStarted = true;

  let wait = RETRY_MIN_MS;
  const run = async () => {
    try {
      wait = nextRetryDelay(wait, await drainQueue());
    } catch (error) {
      console.error(`[queue] drain failed: ${(error as Error).message}`);
      wait = nextRetryDelay(wait, "failed");
    }
    setTimeout(run, wait).unref?.();
  };
  setTimeout(run, 20_000).unref?.();
  console.log(
    `[queue] retrying queued meals every ${RETRY_MIN_MS / 60000}m, backing off to ${RETRY_MAX_MS / 60000}m while one keeps failing`,
  );
}
