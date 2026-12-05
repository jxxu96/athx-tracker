import type { EstimatedFrom } from "./domain.ts";

/*
 * The form's half of reusing a past meal's figures: what it holds about the
 * words its figures were estimated from, and what a saved meal keeps of it.
 * The server's half, which makes the key and finds the past meal, is
 * `lib/repeat-estimate.ts`, kept apart because it hashes with node:crypto.
 */

/** A key the server made of some words and the food notes. */
export const REPEAT_KEY = /^[0-9a-f]{32}$/;

/** The header an estimate's key comes back in, on a stream and on one body alike. */
export const REPEAT_KEY_HEADER = "X-Athx-Repeat-Key";

/** The past meal whose figures were used, as the form names it. */
export type ReusedFrom = { day: string; name: string };

/**
 * What the form holds once a whole meal is estimated from words alone: the
 * key, the estimate's confidence, whether a reply has changed it since, and,
 * when the figures were a past meal's, which one.
 */
export type RepeatHeld = EstimatedFrom & { from?: ReusedFrom };

/** The key an estimate came back with, when it came with one. */
export function repeatKeyOf(headers: Headers): string | null {
  const key = headers.get(REPEAT_KEY_HEADER);
  return key && REPEAT_KEY.test(key) ? key : null;
}

const CONFIDENCE = ["low", "medium", "high"] as const;

export function reusedFromOf(value: unknown): ReusedFrom | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { day, name } = value as Record<string, unknown>;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof name === "string"
    ? { day, name: name.slice(0, 300) }
    : undefined;
}

/** Read back from a draft, or from a saved meal opened to edit. Anything else is nothing. */
export function repeatHeldOf(value: unknown): RepeatHeld | null {
  if (!value || typeof value !== "object") return null;
  const { key, confidence, replied, from } = value as Record<string, unknown>;
  if (typeof key !== "string" || !REPEAT_KEY.test(key)) return null;
  const sure = CONFIDENCE.find((level) => level === confidence);
  if (!sure) return null;
  const reused = reusedFromOf(from);
  return { key, confidence: sure, ...(replied === true ? { replied: true } : {}), ...(reused ? { from: reused } : {}) };
}

/**
 * What a saved meal keeps. It is kept however the figures were changed since,
 * so the latest meal of those words says whether they still stand: the
 * server reuses them only from a meal saved as estimated (`source` "grok")
 * that no reply changed. confidence is the form's, which follows a change
 * of which answers count, or null for a saved meal opened to edit.
 */
export function estimatedFrom(
  held: RepeatHeld | null,
  confidence: EstimatedFrom["confidence"] | null,
): EstimatedFrom | undefined {
  if (!held) return undefined;
  return {
    key: held.key,
    confidence: confidence ?? held.confidence,
    ...(held.replied ? { replied: true } : {}),
  };
}
