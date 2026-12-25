import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const records = sqliteTable("records", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  athlete: text("athlete").notNull(),
  day: text("day").notNull(),
  payload: text("payload").notNull(),
  createdAt: text("created_at").notNull(),
});
export const settings = sqliteTable("settings", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  revision: integer("revision").notNull().default(1),
});
export const limits = sqliteTable("estimate_limits", {
  id: text("id").primaryKey(),
  count: integer("count").notNull().default(0),
});

/** Failed sign-in attempts per client, so a public deployment cannot be brute forced. */
export const loginAttempts = sqliteTable("login_attempts", {
  id: text("id").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: integer("window_start").notNull().default(0),
  lockedUntil: integer("locked_until").notNull().default(0),
});

/**
 * The photos of a meal saved to be estimated in the background, held until
 * the worker has estimated it and then deleted. Apart from the journal, so a
 * meal's record stays small and its photos never reach a backup or a phone.
 */
export const queuedPhotos = sqliteTable("queued_photos", {
  id: text("id").primaryKey(),
  /** The photos as JSON, each a JPEG as base64. */
  photos: text("photos").notNull(),
  /**
   * The ids of the meals sent with them that the server has not seen saved or
   * deleted yet, as JSON. Two for a meal logged for both, which are saved one
   * after the other, so the second can wait on the phone while the first is
   * estimated, and the photos must still be there for it.
   */
  waiting: text("waiting").notNull(),
  /** Milliseconds since the epoch, for clearing out a set no meal took. */
  createdAt: integer("created_at").notNull(),
});

/** AI results are attached to a browser draft by ID, separate from saved sessions. */
export const workoutFills = sqliteTable("workout_fills", {
  id: text("id").primaryKey(),
  input: text("input"),
  result: text("result"),
  leasedUntil: integer("leased_until").notNull().default(0),
  limitBucket: text("limit_bucket"),
});
