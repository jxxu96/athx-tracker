/**
 * Where on Setup a pointer elsewhere in the app takes you. "Add them in Setup"
 * was text to read; it now opens Setup on the field it means. The ids are
 * shared so the pointer and the field cannot drift apart.
 */
export type SetupPerson = "hippos" | "gators";

export const setupField = {
  bodyweight: (athlete: SetupPerson) => `setup-${athlete}-bodyweight`,
  height: (athlete: SetupPerson) => `setup-${athlete}-height`,
  /** A daily target: calories, protein, carbs or fat. */
  target: (athlete: SetupPerson, key: string) => `setup-${athlete}-target-${key}`,
  /** The first daily target, which is where setting them starts. */
  targets: (athlete: SetupPerson) => `setup-${athlete}-target-calories`,
  lift: (athlete: SetupPerson, key: string) => `setup-${athlete}-lift-${key}`,
  /** The lift targets as a whole, for a pointer that needs all of them. */
  lifts: "setup-lift-targets",
  goal: (zone: "endurance" | "metcon") => `setup-goal-${zone}`,
  estimator: "setup-estimator",
} as const;

/** The event a pointer sends; the shell opens Setup and goes to the field. */
export const OPEN_SETUP = "athx-open-setup";

export function openSetup(field: string) {
  window.dispatchEvent(new CustomEvent<string>(OPEN_SETUP, { detail: field }));
}
