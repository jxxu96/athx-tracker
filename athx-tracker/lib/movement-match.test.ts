import assert from "node:assert/strict";
import { test } from "node:test";
import { METCON, PRESETS } from "./domain.ts";
import { EXERCISES } from "./exercises.ts";
import { alignWorkoutDraft, matchMovement } from "./movement-match.ts";
import { workoutDraftSchema, type WorkoutDraft } from "./workout-draft.ts";

const { WORKOUT_INSTRUCTIONS, cleanWorkout } = await import(
  new URL("../../estimator/workout.mjs", import.meta.url).href
);

const emptyLift = { kg: null, sets: null, reps: null, detail: [] };
const emptyStation = { completed: null, seconds: null, kg: null };
const lift = (name: string, hippos = { kg: 100, sets: 3, reps: 5, detail: [] }) => ({
  name, hippos, gators: emptyLift,
});
const station = (name: string, over: Record<string, unknown> = {}) => ({
  name, unit: "reps" as const, target: 20, block: "metcon" as const,
  hippos: { completed: 20, seconds: null, kg: null }, gators: emptyStation, ...over,
});

const base = (): WorkoutDraft => ({
  title: "Session", category: "Strength", customCategory: "", notes: "", assumptions: "",
  elapsed: { hippos: null, gators: null },
  lifts: [lift("Deadlift")],
  stations: [],
});

function settled(draft: WorkoutDraft) {
  const next = alignWorkoutDraft(draft);
  assert.equal(workoutDraftSchema.safeParse(next).success, true, JSON.stringify(workoutDraftSchema.safeParse(next)));
  assert.ok(cleanWorkout(next), JSON.stringify(next));
  return next;
}

test("a renamed lift keeps every set", () => {
  const hippos = { kg: null, sets: null, reps: null, detail: [{ kg: 60, reps: 5, failed: false }, { kg: 80, reps: 3, failed: true }] };
  const next = settled({ ...base(), lifts: [{ name: "deadlifts", hippos, gators: emptyLift }] });
  assert.deepEqual(next.lifts, [{ name: "Deadlift", hippos, gators: emptyLift }]);
});

test("typos, plurals and abbreviations use the list spelling", () => {
  const names = [
    ["deadlifts", "Deadlift"],
    ["deadlif", "Deadlift"],
    ["dl", "Deadlift"],
    ["bak squat", "Back squat"],
    ["bakc squat", "Back squat"],
    ["backsqaut", "Back squat"],
    ["OHP", "Overhead press"],
    ["military press", "Overhead press"],
    ["db bench", "DB bench press"],
    ["dumbbell bench press", "DB bench press"],
    ["barbell bench press", "Bench press"],
    ["incline bench", "Incline bench press"],
    ["g2oh", "DB ground to overhead"],
    ["burpee over the bench", "Burpees over bench"],
    ["kipping pull-ups", "Pull-up"],
    ["clean", "Power clean"],
    ["step-ups", "Step-up"],
    ["lat pull down", "Lat pulldown"],
    ["5k run", "Run"],
    ["opening row", "Opening row"],
    ["c&j", "Clean and jerk"],
    ["pc", "Power clean"],
    ["split squats", "Bulgarian split squat"],
    ["squat", "Back squat"],
    ["squats", "Back squat"],
    ["sq", "Back squat"],
    ["barbell squat", "Back squat"],
    ["weighted squats", "Back squat"],
    ["bar squat", "Back squat"],
    ["high bar squat", "Back squat"],
    ["low bar squats", "Back squat"],
    ["sqaut", "Back squat"],
    ["squatt", "Back squat"],
    ["assault bike", "Bike erg"],
    ["Lu Raises", "Lu Raises"],
    ["tricep kickbacks", "Tricep kickbacks"],
    ["triceps kickback", "Tricep kickbacks"],
    ["kickbacks", "Tricep kickbacks"],
    ["ytw", "YTWs"],
    ["YTWs", "YTWs"],
    ["Y-T-W", "YTWs"],
    ["y t w", "YTWs"],
  ] as const;
  for (const [heard, listed] of names) {
    const match = matchMovement(heard);
    assert.equal(match.name, listed, heard);
    assert.equal(match.note, null, heard);
  }
});

test("a name that every object inherits, like constructor, is just a name", () => {
  for (const heard of ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf push"]) {
    const match = matchMovement(heard);
    assert.equal(match.listed, false, heard);
    assert.equal(match.name, heard, heard);
  }
});

test("a different movement stays typed and the note says it is not in the list", () => {
  for (const heard of ["sumo deadlift", "dumbbell deadlift", "cable reverse fly"]) {
    const match = matchMovement(heard);
    assert.equal(match.name, heard, heard);
    assert.equal(match.listed, false, heard);
    assert.match(match.note ?? "", new RegExp(`Left as typed: "${heard}" is not in the list`));
  }
});

test("a bare word that is several list items stays typed and names them", () => {
  const press = matchMovement("press");
  assert.equal(press.name, "press");
  assert.match(press.note ?? "", /could be Overhead press, Push press or Bench press/);
});

test("retired movements stay off the list", () => {
  const retired = [
    "Wall ball", "wall balls", "Romanian deadlift", "rdl", "Hip thrust", "hip thrusts",
    "Farmer carry", "farmer's walk", "Sandbag clean", "Sled push", "Sled pull",
    "Thruster", "Box jump", "Double under", "double unders", "du",
  ];
  for (const heard of retired) {
    const match = matchMovement(heard);
    assert.equal(match.listed, false, heard);
    assert.equal(match.name, heard, heard);
  }
  for (const name of ["Wall ball", "Romanian deadlift", "Hip thrust", "Farmer carry", "Sandbag clean", "Sled push", "Sled pull", "Thruster", "Box jump", "Double under"]) {
    assert.equal(EXERCISES.some((group) => group.items.includes(name)), false, name);
    assert.equal(WORKOUT_INSTRUCTIONS.includes(name), false, name);
  }
});

test("a named squat stays that movement, and a different squat stays typed", () => {
  for (const [heard, listed] of [
    ["front squat", "Front squat"],
    ["front squats", "Front squat"],
    ["goblet squat", "Goblet squat"],
    ["sandbag squats", "Sandbag squats"],
    ["fs", "Front squat"],
    ["fsq", "Front squat"],
  ] as const) {
    const match = matchMovement(heard);
    assert.equal(match.name, listed, heard);
    assert.equal(match.note, null, heard);
  }
  for (const heard of ["overhead squat", "air squat", "box squat", "pause squat", "squat jerk", "high front squat"]) {
    const match = matchMovement(heard);
    assert.equal(match.name, heard, heard);
    assert.equal(match.listed, false, heard);
  }
});

test("a draft keeps list names and records only the names that were too far off", () => {
  const next = settled({
    ...base(),
    lifts: [lift("deadlifts"), lift("bak squat"), lift("cable reverse fly")],
  });
  assert.deepEqual(next.lifts.map((row) => row.name), ["Deadlift", "Back squat", "cable reverse fly"]);
  assert.equal(next.notes, 'Left as typed: "cable reverse fly" is not in the list.');
  assert.equal(next.category, "Strength");
  assert.deepEqual(settled(next), next, "aligning again does not add another note");
});

test("a note the model already wrote is not repeated", () => {
  const notes = 'Left as typed: "cable reverse fly" is not in the list.';
  const next = settled({ ...base(), notes, lifts: [lift("cable reverse fly")] });
  assert.equal(next.notes, notes);
});

test("metcon, athx and the circuit become the existing stations", () => {
  const next = settled({
    ...base(),
    category: "Strength",
    lifts: [lift("deadlifts")],
    stations: [station("the metcon", { unit: "rounds", target: 1 })],
  });
  assert.equal(next.category, "Mixed");
  assert.equal(next.lifts[0].name, "Deadlift");
  assert.deepEqual(next.stations.map((row) => row.name), METCON.map((row) => row.name));
  assert.deepEqual(next.stations.map((row) => row.target), METCON.map((row) => row.target));
  assert.equal(next.notes, "");
});

test("a MetCon with no named stations is the circuit, and a named station is left alone", () => {
  const whole = settled({ ...base(), category: "MetCon", lifts: [], stations: [] });
  assert.equal(whole.category, "MetCon");
  assert.deepEqual(whole.stations.map((row) => row.name), METCON.map((row) => row.name));

  const partial = settled({
    ...base(),
    category: "MetCon",
    lifts: [],
    stations: [station("opening row", { unit: "cal", target: 40, hippos: { completed: 40, seconds: null, kg: null } })],
  });
  assert.deepEqual(partial.stations.map((row) => row.name), ["Opening row"]);
});

test("an ATHX station described as a lift becomes a MetCon station of all its reps", () => {
  const sets = (kg: number | null, count: number | null, reps: number | null) => ({ kg, sets: count, reps, detail: [] });
  const next = alignWorkoutDraft({
    ...base(),
    lifts: [lift("Deadlift"), { name: "db bench", hippos: sets(20, 3, 10), gators: sets(25, 3, 8) }],
  });
  assert.equal(next.category, "Mixed");
  assert.deepEqual(next.lifts.map((row) => row.name), ["Deadlift"]);
  assert.deepEqual(next.stations, [{
    name: "DB bench press", unit: "reps", target: 30, block: "metcon", fromLift: true,
    hippos: { completed: 30, seconds: null, kg: 20 }, gators: { completed: 24, seconds: null, kg: 25 },
  }]);
  const known = { ...next, stations: next.stations.map(({ fromLift, ...row }) => (assert.ok(fromLift), row)) };
  assert.equal(workoutDraftSchema.safeParse(known).success, true);

  // What was not said stays blank, and unweighted is no load.
  const burpees = alignWorkoutDraft({ ...base(), lifts: [{ name: "Burpees over bench", hippos: sets(0, 3, null), gators: emptyLift }] });
  assert.deepEqual(burpees.stations.map((row) => [row.target, row.hippos, row.gators]), [[30, emptyStation, emptyStation]]);
  // Other shows stations, so it keeps its type and its name.
  const other = alignWorkoutDraft({ ...base(), category: "Other", customCategory: "Yoga", lifts: [lift("Sandbag squats")] });
  assert.deepEqual([other.category, other.customCategory, other.lifts.length, other.stations.length], ["Other", "Yoga", 0, 1]);
});

test("a station described at several weights is a station for each, and a failed set stays a lift", () => {
  const set = (kg: number, reps: number, failed = false) => ({ kg, reps, failed });
  const detailed = (...detail: ReturnType<typeof set>[]) => ({ kg: null, sets: null, reps: null, detail });
  const next = alignWorkoutDraft({
    ...base(),
    lifts: [{ name: "DB bench press", hippos: detailed(set(15, 12), set(20, 10), set(15, 8)), gators: detailed(set(25, 10), set(25, 9)) }],
  });
  assert.deepEqual(next.stations.map((row) => [row.hippos.kg, row.hippos.completed, row.gators.kg, row.gators.completed]),
    [[15, 20, 25, 19], [20, 10, null, null]]);

  const failed = settled({ ...base(), lifts: [{ name: "DB bench press", hippos: detailed(set(20, 10), set(25, 8, true)), gators: emptyLift }] });
  assert.equal(failed.category, "Strength");
  assert.deepEqual([failed.lifts.length, failed.stations.length], [1, 0]);
});

test("named workouts match Solidcore and Tennis, and an unknown one is called out", () => {
  const solid = settled({ ...base(), category: "Other", customCategory: "solid core class", lifts: [], stations: [] });
  assert.equal(solid.category, "Solidcore");
  assert.equal(solid.customCategory, "");
  assert.equal(solid.notes, "");

  const tennis = settled({ ...base(), category: "Other", customCategory: "tenis", lifts: [], stations: [] });
  assert.equal(tennis.category, "Tennis");

  const ytw = settled({ ...base(), category: "Other", customCategory: "Y-T-W", lifts: [], stations: [] });
  assert.equal(ytw.category, "Strength");
  assert.equal(ytw.customCategory, "");
  assert.deepEqual(ytw.lifts.map((row) => row.name), ["YTWs"]);
  assert.equal(ytw.notes, "");

  const yoga = settled({ ...base(), category: "Other", customCategory: "Yoga", lifts: [], stations: [] });
  assert.equal(yoga.category, "Other");
  assert.equal(yoga.customCategory, "Yoga");
  assert.match(yoga.notes, /"Yoga" is not a workout in the list/);
});

test("the workout prompt names every listed movement and workout", () => {
  for (const name of EXERCISES.flatMap((group) => group.items))
    assert.equal(WORKOUT_INSTRUCTIONS.includes(name), true, name);
  for (const station of METCON)
    assert.equal(WORKOUT_INSTRUCTIONS.includes(station.name), true, station.name);
  for (const preset of PRESETS)
    assert.equal(WORKOUT_INSTRUCTIONS.includes(preset.label), true, preset.label);
});
