import type { FeatureRequest } from "./domain.ts";

/**
 * A change to one request: its wording, whether it is done, or both. It is
 * sent on its own rather than as the whole request, so the server applies it
 * to the request as it stands there, and what the other phone changed in the
 * meantime is kept: new wording saved here does not reopen a request marked
 * done there, and Done here does not undo wording changed there.
 * done: false reopens it.
 */
export type RequestChange = { text?: string; done?: boolean };

export function applyRequestChange(record: FeatureRequest, change: RequestChange): FeatureRequest {
  const next: FeatureRequest = { ...record };
  if (change.text !== undefined) next.text = change.text;
  if (change.done === true) next.done = true;
  else if (change.done === false) delete next.done;
  return next;
}

/** Two changes to the same request as one, the later winning field by field. */
export function mergeRequestChanges(earlier: RequestChange, later: RequestChange): RequestChange {
  const text = later.text ?? earlier.text;
  const done = later.done ?? earlier.done;
  return { ...(text !== undefined ? { text } : {}), ...(done !== undefined ? { done } : {}) };
}
