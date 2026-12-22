import { gatewayAllowed } from "./gateway";
import { database, runtime } from "./server";
import { claimWorkoutCall, releaseWorkoutCall, WORKOUT_CALLS_A_DAY } from "./workout-limit";
import {
  workoutDraftSchema, type WorkoutFill, type WorkoutFillResult, type WorkoutInput,
} from "./workout-draft";

const BUDGET_MS = 61_600;
const ESTIMATE_TIMEOUT_MS = BUDGET_MS + 5000;
const LEASE_MS = 120_000;
const CHECK_MS = 5000;
const LIMIT_REACHED = `The team's ${WORKOUT_CALLS_A_DAY} daily workout drafts have been used. Fill the form by hand or try tomorrow.`;
const pending = { pending: true } as const;

type Answer = { result: WorkoutFillResult; status: number };

const failure = (error: string, status: number): Answer => ({ result: { error }, status });

async function estimateWorkout(input: WorkoutInput): Promise<Answer> {
  const config = runtime();
  if (!config.GROK_GATEWAY_URL || !config.GROK_GATEWAY_TOKEN)
    return failure("Connect the subscription-backed estimator in Setup to fill workouts with AI. You can still fill the form by hand.", 503);
  if (!gatewayAllowed(config.GROK_GATEWAY_URL))
    return failure("The estimator address must be HTTPS, or on your private network.", 503);

  try {
    const response = await fetch(config.GROK_GATEWAY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.GROK_GATEWAY_TOKEN}` },
      body: JSON.stringify({ ...input, task: "workout", budgetMs: BUDGET_MS }),
      signal: AbortSignal.timeout(ESTIMATE_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = await response.json().then((body: { detail?: unknown }) =>
        typeof body.detail === "string" ? body.detail.slice(0, 300) : "").catch(() => "");
      return failure(response.status === 401
        ? "The estimator rejected our token. Check both sides match."
        : `The AI could not fill this workout. Try again or fill it by hand.${detail ? ` ${detail}` : ""}`, 502);
    }
    const parsed = workoutDraftSchema.safeParse(await response.json());
    if (!parsed.success)
      return failure("The AI returned an unusable workout. Your form is unchanged. Try again with more detail.", 502);
    const provider = ["codex", "claude", "grok"].find(name => name === response.headers.get("x-athx-provider"));
    return { result: { draft: parsed.data, ...(provider ? { provider } : {}) }, status: 200 };
  } catch {
    return failure("The estimator did not answer with a workout. Your description is kept; try again or fill the form by hand.", 503);
  }
}

export async function estimateWorkoutDirectly(input: WorkoutInput) {
  const bucket = claimWorkoutCall();
  if (!bucket) return failure(LIMIT_REACHED, 429);
  const answer = await estimateWorkout(input);
  if ("error" in answer.result) releaseWorkoutCall(bucket);
  return answer;
}

export function workoutFillStatus(id: string): WorkoutFillResult | typeof pending | null {
  const row = database().prepare("SELECT result FROM workout_fills WHERE id = ?").get(id) as
    { result: string | null } | undefined;
  if (!row) return null;
  return row.result ? JSON.parse(row.result) as WorkoutFillResult : pending;
}

export function enqueueWorkoutFill({ jobId, ...input }: WorkoutFill) {
  // The form saves its ID before posting. Reopening it after a reload can send
  // the same request even if the first response never made it to the browser.
  database().prepare("INSERT OR IGNORE INTO workout_fills (id, input) VALUES (?, ?)")
    .run(jobId, JSON.stringify(input));
  const status = workoutFillStatus(jobId) ?? pending;
  if ("pending" in status) kickWorkoutFillWorker();
  return status;
}

type Queued = { id: string; input: string; limit_bucket: string | null };

function claimFill() {
  const sqlite = database();
  return sqlite.transaction(() => {
    const now = Date.now();
    const row = sqlite.prepare(
      "SELECT id, input, limit_bucket FROM workout_fills WHERE result IS NULL AND leased_until <= ? ORDER BY rowid LIMIT 1",
    ).get(now) as Queued | undefined;
    if (!row) return null;
    const lease = now + LEASE_MS;
    // An interrupted worker already reserved a call. Reuse it when its lease
    // expires so an app restart cannot charge the same job twice.
    const bucket = row.limit_bucket ?? claimWorkoutCall();
    sqlite.prepare("UPDATE workout_fills SET leased_until = ?, limit_bucket = ? WHERE id = ?")
      .run(lease, bucket, row.id);
    return { ...row, lease, bucket };
  }).immediate();
}

async function drainWorkoutFills() {
  const sqlite = database();
  for (let job = claimFill(); job; job = claimFill()) {
    const result = job.bucket
      ? (await estimateWorkout(JSON.parse(job.input) as WorkoutInput)).result
      : { error: LIMIT_REACHED };
    const { id, lease, bucket } = job;
    sqlite.transaction(() => {
      const write = sqlite.prepare(
        "UPDATE workout_fills SET result = ?, input = NULL, limit_bucket = NULL WHERE id = ? AND leased_until = ?",
      ).run(JSON.stringify(result), id, lease);
      if (write.changes && bucket && "error" in result) releaseWorkoutCall(bucket);
    }).immediate();
  }
}

// Next can load the route and instrumentation in different bundles. Keep
// one worker in the process. SQLite leases also cover restarts.
const worker = globalThis as unknown as { athxWorkoutBusy?: boolean; athxWorkoutTimer?: NodeJS.Timeout };

function kickWorkoutFillWorker() {
  if (worker.athxWorkoutBusy) return;
  worker.athxWorkoutBusy = true;
  void drainWorkoutFills().catch((error: Error) => {
    console.error(`[workout fill] ${error.message}`);
  }).finally(() => {
    worker.athxWorkoutBusy = false;
  });
}

export function startWorkoutFillWorker() {
  worker.athxWorkoutTimer ??= setInterval(kickWorkoutFillWorker, CHECK_MS).unref();
}
