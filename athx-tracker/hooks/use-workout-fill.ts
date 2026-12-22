import { useEffect, useEffectEvent, useRef } from "react";
import { api, message } from "@/lib/client";
import type { WorkoutFill, WorkoutFillResult } from "@/lib/workout-draft";

type FillStatus = WorkoutFillResult | { pending: true };
const endpoint = "/api/workout-draft";

function submit(fill: WorkoutFill) {
  // The input fits in a keepalive request, so the first submission can reach
  // the app even if the user leaves the page as soon as they tap Fill.
  return api<FillStatus>(endpoint, {
    method: "POST", body: JSON.stringify(fill), keepalive: true,
  });
}

export function useWorkoutFill(
  fill: WorkoutFill | null,
  columnKey: string,
  onComplete: (result: WorkoutFillResult) => void,
) {
  const submitted = useRef<{ id: string; response: Promise<FillStatus> } | null>(null);
  const complete = useEffectEvent(onComplete);

  useEffect(() => {
    if (!fill) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function watch(job: WorkoutFill) {
      if (job.athletes.join(",") !== columnKey) {
        complete({ error: "The athlete selection changed. Fill the workout again for the selected athletes." });
        return;
      }
      let accepted = false;
      while (!signal.aborted) {
        try {
          const response = accepted
            ? await api<FillStatus>(`${endpoint}?id=${job.jobId}`, { signal })
            : await (submitted.current?.id === job.jobId ? submitted.current.response : submit(job));
          if (signal.aborted) return;
          if (!("pending" in response)) {
            complete(response);
            return;
          }
          accepted = true;
        } catch (error) {
          if (signal.aborted) return;
          submitted.current = null;
          const status = (error as { status?: number }).status;
          if (status && status < 500) {
            complete({ error: message(error) });
            return;
          }
          // An unavailable server can still have the saved job. Check again
          // with the same ID once the network or server comes back.
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }
    void watch(fill);
    return () => controller.abort();
  }, [fill, columnKey]);

  return (job: WorkoutFill) => {
    const response = submit(job);
    void response.catch(() => {}); // The effect reports the error when it watches this job.
    submitted.current = { id: job.jobId, response };
  };
}
