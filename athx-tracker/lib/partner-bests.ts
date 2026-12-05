import { formatWeight, type WeightUnit } from "./domain.ts";
import type { NewBest, SharedBest } from "./bests.ts";

/**
 * Telling the other phone about a new best. The phone a session is saved on
 * says so when it saves; every other phone hears it the next time it opens,
 * or comes back to the app. There are no accounts, so "the other of you" is
 * any phone that did not save it: each keeps the ids of the sessions saved
 * on it, and when it last asked the server.
 */
const STORAGE_KEY = "athx-partner-bests";
/** Ids kept of sessions saved here: far more than are saved between two visits. */
const MINE_LIMIT = 200;

export type Seen = {
  /** The server's time when this phone last asked, or null before it ever has. */
  since: string | null;
  /** Sessions saved on this phone, newest last. */
  mine: string[];
};

/** One athlete's news: each lift at the best it reached. */
export type PartnerNews = { athlete: NewBest["athlete"]; bests: NewBest[] };

function storage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readSeen(): Seen {
  try {
    const parsed = JSON.parse(storage()?.getItem(STORAGE_KEY) ?? "null") as unknown;
    if (!parsed || typeof parsed !== "object") return { since: null, mine: [] };
    const { since, mine } = parsed as Record<string, unknown>;
    return {
      since: typeof since === "string" ? since : null,
      mine: Array.isArray(mine) ? mine.filter((id): id is string => typeof id === "string") : [],
    };
  } catch {
    return { since: null, mine: [] };
  }
}

function writeSeen(seen: Seen) {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(seen));
  } catch {
    // Private mode or a full store: this phone may be told of its own best, which is harmless.
  }
}

/** Adds sessions to the ones saved here, the oldest dropping off past the limit. */
export function withMine(seen: Seen, ids: readonly string[]): Seen {
  const mine = [...seen.mine.filter((id) => !ids.includes(id)), ...ids].slice(-MINE_LIMIT);
  return { ...seen, mine };
}

/**
 * Called before a session is sent, so an answer that crosses the save on the
 * way never tells this phone about its own best.
 */
export function markSavedHere(ids: readonly string[]) {
  if (ids.length) writeSeen(withMine(readSeen(), ids));
}

/** Asked up to `now`: the next ask starts there. */
export function markAsked(now: string) {
  writeSeen({ ...readSeen(), since: now });
}

function heavier(a: NewBest, b: NewBest) {
  return a.kg > b.kg || (a.kg === b.kg && a.reps > b.reps);
}

/**
 * What to tell this phone: sessions saved elsewhere, grouped by athlete in
 * the order they came. A lift beaten twice since the last visit is told once,
 * at the heavier of the two.
 */
export function partnerNews(found: readonly SharedBest[], mine: readonly string[]): PartnerNews[] {
  const news: PartnerNews[] = [];
  for (const session of found) {
    if (mine.includes(session.id)) continue;
    let entry = news.find((item) => item.athlete === session.athlete);
    if (!entry) news.push((entry = { athlete: session.athlete, bests: [] }));
    for (const best of session.bests) {
      const held = entry.bests.findIndex((item) => item.name === best.name);
      if (held === -1) entry.bests.push(best);
      else if (heavier(best, entry.bests[held])) entry.bests[held] = best;
    }
  }
  return news;
}

/** One line of the popup: "Deadlift, 140 kg × 3". */
export function partnerBestLine(best: NewBest, unit: WeightUnit) {
  return `${best.name}, ${formatWeight(best.kg, unit)} × ${best.reps}`;
}
