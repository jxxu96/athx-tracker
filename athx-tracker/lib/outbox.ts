import type { RecordItem } from "./domain.ts";
import { applyRequestChange, mergeRequestChanges, type RequestChange } from "./request-change.ts";

/**
 * Saves and deletes the server has not had yet, kept on the phone until it
 * answers. Records carry ids made on the phone and the endpoint upserts on
 * them, so sending one twice is harmless: a save that did land before the
 * connection dropped is only written again.
 *
 * Browser storage, because this is one phone's unsent work and nobody
 * else's. It can be refused, in a private window or with site data blocked,
 * and then nothing waits: the save fails as it did before, and says so.
 */
export type OutboxEntry =
  | { seq: number; op: "save"; record: RecordItem; error?: string }
  | { seq: number; op: "delete"; id: string; error?: string }
  /**
   * A change to a request the server already has: only what changed, so the
   * server applies it to the request as it stands there when it is sent.
   */
  | { seq: number; op: "change"; id: string; change: RequestChange; error?: string }
  /**
   * A meal's photos for its background estimate, under the id its records
   * point to as photoSet, with those records' ids. Only the list is here: the
   * photos are in IndexedDB (`lib/photo-outbox.ts`), since six of them would
   * fill the browser storage this list lives in. Sent ahead of the records,
   * which wait behind them.
   */
  | { seq: number; op: "photos"; id: string; meals: string[]; error?: string };

export const OUTBOX_KEY = "athx-outbox";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readOutbox(store: Storage | null = storage()): OutboxEntry[] {
  try {
    const parsed = JSON.parse(store?.getItem(OUTBOX_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

/** False when the phone would not keep it, so the caller knows nothing is waiting. */
export function writeOutbox(entries: OutboxEntry[], store: Storage | null = storage()) {
  try {
    if (!store) return false;
    store.setItem(OUTBOX_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

const idOf = (entry: OutboxEntry) => (entry.op === "save" ? entry.record.id : entry.id);
/** What a meal points to its photos by, if it does. */
const photoSetOf = (record: RecordItem) => (record.kind === "meal" ? record.photoSet : undefined);
const next = (entries: OutboxEntry[]) => entries.reduce((n, entry) => Math.max(n, entry.seq), 0) + 1;

/** The latest version of a record replaces anything already waiting for it. */
export function enqueueSave(entries: OutboxEntry[], record: RecordItem): OutboxEntry[] {
  return [
    ...entries.filter((entry) => idOf(entry) !== record.id),
    { seq: next(entries), op: "save", record },
  ];
}

/**
 * A delete replaces a waiting save. The server may hold an earlier version
 * of the record or may never have seen it; deleting an id it does not have
 * is harmless, so the delete is sent either way.
 */
export function enqueueDelete(entries: OutboxEntry[], id: string): OutboxEntry[] {
  return [...entries.filter((entry) => idOf(entry) !== id), { seq: next(entries), op: "delete", id }];
}

/**
 * A request changed while the server cannot be reached. One still waiting to
 * be saved whole takes the change into that save, since the server has
 * nothing yet to apply it to. Otherwise it joins any change already waiting
 * for that request, the later winning field by field. One waiting to be
 * deleted stays deleted.
 */
export function enqueueChange(entries: OutboxEntry[], id: string, change: RequestChange): OutboxEntry[] {
  const waiting = entries.find((entry) => idOf(entry) === id);
  if (waiting?.op === "delete") return entries;
  if (waiting?.op === "save")
    return waiting.record.kind === "request" ? enqueueSave(entries, applyRequestChange(waiting.record, change)) : entries;
  return [
    ...entries.filter((entry) => idOf(entry) !== id),
    {
      seq: next(entries),
      op: "change",
      id,
      change: waiting?.op === "change" ? mergeRequestChanges(waiting.change, change) : change,
    },
  ];
}

/** A meal's photos, to send ahead of the records listed. */
export function enqueuePhotos(entries: OutboxEntry[], id: string, meals: readonly string[]): OutboxEntry[] {
  return [...entries.filter((entry) => idOf(entry) !== id), { seq: next(entries), op: "photos", id, meals: [...meals] }];
}

/**
 * The photos a record points to, while they still wait on this phone. The
 * record must not reach the server before them: the worker would estimate
 * it from its words alone.
 */
export function photosWaitingFor(entries: readonly OutboxEntry[], record: RecordItem) {
  const set = photoSetOf(record);
  if (!set) return undefined;
  return entries.find(
    (entry): entry is Extract<OutboxEntry, { op: "photos" }> => entry.op === "photos" && entry.id === set && !entry.error,
  );
}

/**
 * Photos the server turned down. Retrying would be refused the same way, so
 * they go, and the meals that point to them wait for an edit or a delete
 * rather than be estimated without them.
 */
export function refusePhotos(entries: OutboxEntry[], id: string, error: string): OutboxEntry[] {
  return entries
    .filter((entry) => !(entry.op === "photos" && entry.id === id))
    .map((entry) =>
      entry.op === "save" && photoSetOf(entry.record) === id ? { ...entry, error: `Its photos were turned down: ${error}` } : entry,
    );
}

/**
 * A save taken back out, as when what it waited behind was turned down and
 * the form still holds it, with the version that waited before it, if one
 * did, put back in its place.
 */
export function withdrawSave(entries: OutboxEntry[], id: string, previous?: OutboxEntry): OutboxEntry[] {
  const rest = entries.filter((entry) => !(entry.op === "save" && entry.record.id === id));
  return previous ? [...rest, previous].sort((a, b) => a.seq - b.seq) : rest;
}

/** The changes waiting, as the Log counts them: photos go with their meal, not as one of their own. */
export function changesWaiting(entries: readonly OutboxEntry[]) {
  return entries.filter((entry) => entry.op !== "photos");
}

/** Once the server has it, unless it has been replaced in the meantime. */
export function settle(entries: OutboxEntry[], seq: number) {
  return entries.filter((entry) => entry.seq !== seq);
}

/** Refused for good, so it waits for an edit or a delete instead of retrying. */
export function refuse(entries: OutboxEntry[], seq: number, error: string): OutboxEntry[] {
  return entries.map((entry) => (entry.seq === seq ? { ...entry, error } : entry));
}

/** The journal as this phone should show it: the server's, with what is still waiting. */
export function applyOutbox(records: readonly RecordItem[], entries: readonly OutboxEntry[]) {
  let out = [...records];
  for (const entry of entries) {
    if (entry.op === "delete") out = out.filter((record) => record.id !== entry.id);
    else if (entry.op === "save") out = [entry.record, ...out.filter((record) => record.id !== entry.record.id)];
    else if (entry.op === "change")
      out = out.map((record) =>
        record.id === entry.id && record.kind === "request" ? applyRequestChange(record, entry.change) : record,
      );
  }
  return out;
}

/**
 * Worth trying again later: no answer at all, a timeout, the server or the
 * proxy in front of it failing, or a session that ended, which signing in
 * again cures. Anything else is the entry itself, and repeating it would be
 * refused the same way.
 */
export function retryable(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return status === undefined || status === 401 || status === 408 || status === 429 || status >= 500;
}

/*
 * The outbox as this page holds it, for useSyncExternalStore. Memory is the
 * truth while the page is open, so a phone that refuses storage still keeps
 * what waits until the page closes; storage is the copy that outlives it, and
 * another tab's change arrives through its storage event.
 */
const NONE: OutboxEntry[] = [];
let held: OutboxEntry[] | null = null;
const listeners = new Set<() => void>();

export function outboxSnapshot() {
  if (held === null) held = readOutbox();
  return held;
}

/** The server has no outbox, so the page renders first with nothing waiting. */
export const serverOutbox = () => NONE;

export function subscribeOutbox(listener: () => void) {
  listeners.add(listener);
  const shared = (event: StorageEvent) => {
    if (event.key !== OUTBOX_KEY) return;
    held = null;
    listener();
  };
  window.addEventListener("storage", shared);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", shared);
  };
}

export function changeOutbox(change: (entries: OutboxEntry[]) => OutboxEntry[]) {
  held = change(outboxSnapshot());
  writeOutbox(held);
  for (const listener of listeners) listener();
}
