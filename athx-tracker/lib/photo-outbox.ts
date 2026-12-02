import { api, message } from "./client.ts";
import type { MealPhoto } from "./meal-photos.ts";
import { changeOutbox, refusePhotos, retryable, settle, type OutboxEntry } from "./outbox.ts";

/*
 * The photos of a meal saved to be estimated in the background, kept on this
 * phone until the server has them, as a save that gets no answer is
 * (`lib/outbox.ts`). A phone puts a page away soon after you swipe to another
 * app, and an upload still running dies with it; kept here first, the photos
 * are sent again when the app comes back, and the meal behind them.
 *
 * IndexedDB, not the browser storage the outbox list lives in, which would
 * not hold six photos of up to a megabyte each.
 */

const DATABASE = "athx-photos";
const STORE = "waiting";

/** An upload of six photos on a slow phone connection, and no longer. */
const SEND_TIMEOUT_MS = 60_000;

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") throw new Error("This browser keeps no photos.");
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The photos on this phone could not be opened."));
  });
}

/** One request, answered once it is written for good. */
async function inStore<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = ask(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("The photos on this phone were not kept."));
    });
  } finally {
    db.close();
  }
}

/** Kept on this phone under the id the meals will point to. False when the phone will not keep them. */
export async function keepPhotos(id: string, photos: MealPhoto[]) {
  try {
    await inStore("readwrite", (store) => store.put(photos, id));
    return true;
  } catch {
    return false;
  }
}

/** Gone from this phone. Failing to is harmless: whatever is left is never sent again. */
async function forgetPhotos(id: string) {
  await inStore("readwrite", (store) => store.delete(id)).catch(() => undefined);
}

/** Sent to wait on the server for the meals listed, which point to them by this id. */
export async function postPhotos(id: string, photos: MealPhoto[], meals: readonly string[]) {
  await api<{ ok: true }>("/api/queued-photos", {
    method: "POST",
    body: JSON.stringify({ id, images: photos, meals }),
    signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(SEND_TIMEOUT_MS) : undefined,
  });
}

/**
 * Photos waiting on this phone, sent. Once the server has them they wait no
 * longer, and neither do photos gone from the phone, which leaves their meals
 * their words. Turned down, they go, the meals that point to them wait for an
 * edit or a delete, and the refusal is thrown. No answer, or photos the phone
 * cannot read just now, is thrown as it came, and they wait for the next try.
 */
export async function sendWaitingPhotos(entry: Extract<OutboxEntry, { op: "photos" }>) {
  const photos = await inStore<MealPhoto[] | undefined>("readonly", (store) => store.get(entry.id));
  if (photos) {
    try {
      await postPhotos(entry.id, photos, entry.meals);
    } catch (error) {
      if (retryable(error)) throw error;
      changeOutbox((entries) => refusePhotos(entries, entry.id, message(error)));
      await forgetPhotos(entry.id);
      throw Object.assign(new Error(`The photos were not saved: ${message(error)}`), {
        status: (error as { status?: number }).status,
      });
    }
  }
  // Forgotten first: a page closed in between leaves a listing with no photos, which the next try clears.
  await forgetPhotos(entry.id);
  changeOutbox((entries) => settle(entries, entry.seq));
}
