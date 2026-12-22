import { BodyTooLarge, guard, json, readBody, tooLarge } from "@/lib/server";
import { workoutFillId, workoutFillSchema, workoutInputSchema } from "@/lib/workout-draft";
import { estimateWorkoutDirectly, enqueueWorkoutFill, workoutFillStatus } from "@/lib/workout-fill-queue";

export async function POST(request: Request) {
  const rejected = await guard(request, true);
  if (rejected) return rejected;
  let body: unknown;
  try {
    body = await readBody(request);
  } catch (error) {
    if (error instanceof BodyTooLarge) return tooLarge();
  }

  const queued = workoutFillSchema.safeParse(body);
  if (queued.success) {
    const result = enqueueWorkoutFill(queued.data);
    return json(result, "pending" in result ? 202 : 200);
  }

  // A journal page left open from before this update still expects the
  // completed draft in its POST response.
  const legacy = workoutInputSchema.safeParse(body);
  if (legacy.success) {
    const { result, status } = await estimateWorkoutDirectly(legacy.data);
    return json(result, status);
  }

  return json({ error: "Describe the workout (3–4000 characters) and choose who it is for." }, 400);
}

export async function GET(request: Request) {
  const rejected = await guard(request);
  if (rejected) return rejected;
  const id = workoutFillId.safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return json({ error: "Invalid workout fill ID." }, 400);
  const result = workoutFillStatus(id.data);
  if (!result) return json({ error: "Workout fill could not be found. Try filling it again." }, 404);
  return json(result);
}
