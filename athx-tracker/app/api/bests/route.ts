import { database, guard, json } from "@/lib/server";
import { bestsSince } from "@/lib/bests";
import type { Workout } from "@/lib/domain";

/** The records table's created_at, which is what `since` is compared with as text. */
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * The new bests in sessions the server has had since a phone last asked, so
 * the other of you hears about them. The answer's `now` is what to ask from
 * next time. With no `since`, a phone asking for the first time, there is
 * nothing to tell: the journal's history is not news.
 */
export async function GET(request: Request) {
  const rejected = await guard(request);
  if (rejected) return rejected;
  // The millisecond before this one: a session saved later in this same
  // millisecond, after the query, would otherwise carry this time and be
  // passed over by the next ask. Stopping short leaves it for that ask.
  const now = new Date(Date.now() - 1).toISOString();
  const since = new URL(request.url).searchParams.get("since");
  if (since === null) return json({ now, bests: [] });
  if (!STAMP.test(since)) return json({ error: "Choose a valid time." }, 400);
  const sqlite = database();
  const fresh = sqlite
    .prepare("SELECT 1 FROM records WHERE kind = 'workout' AND athlete != 'team' AND created_at > ? AND created_at <= ? LIMIT 1")
    .get(since, now);
  if (!fresh) return json({ now, bests: [] });
  const rows = sqlite
    .prepare("SELECT payload, created_at FROM records WHERE kind = 'workout' AND athlete != 'team' AND created_at <= ?")
    .all(now) as { payload: string; created_at: string }[];
  const saved = rows.map((row) => ({ workout: JSON.parse(row.payload) as Workout, createdAt: row.created_at }));
  return json({ now, bests: bestsSince(saved, since) });
}
