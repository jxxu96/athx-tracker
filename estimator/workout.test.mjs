import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BURN_INSTRUCTIONS, BURN_TASK, WORKOUT_BURN_INSTRUCTIONS, WORKOUT_BURN_TASK, WORKOUT_INSTRUCTIONS, WORKOUT_TASK,
  bodyweightLine, burnDescription,
} from "./workout.mjs";

process.env.ESTIMATOR_TOKEN = "test-token-at-least-16-chars";
process.env.ESTIMATOR_ORDER = "codex,claude";
const { estimate, PROVIDERS } = await import("./server.mjs");
const whole = {
  title: "Deadlift", category: "Strength", customCategory: "", notes: "", assumptions: "",
  elapsed: { hippos: null, gators: null }, stations: [],
  lifts: [{ name: "Deadlift", hippos: { kg: 83.91458845, sets: 1, reps: 2, detail: [] },
    gators: { kg: null, sets: null, reps: null, detail: [] } }],
};

test("workout requests reject a meal-shaped answer and fall back to a usable workout", async () => {
  const original = { codex: { ...PROVIDERS.codex }, claude: { ...PROVIDERS.claude } };
  try {
    PROVIDERS.codex.bin = PROVIDERS.claude.bin = () => process.execPath;
    PROVIDERS.codex.args = () => ["-e", 'process.stdout.write(JSON.stringify({name:"rice",calories:100,protein:2,carbs:20,fat:1}))'];
    PROVIDERS.claude.args = () => ["-e", `process.stdout.write(${JSON.stringify(JSON.stringify({ structured_output: whole }))})`];
    const result = await estimate("Hippos deadlift 1 x 2 at 185 lb", 20000, WORKOUT_TASK);
    assert.equal(result.provider, "claude");
    assert.deepEqual(result.estimate, whole);
  } finally {
    Object.assign(PROVIDERS.codex, original.codex);
    Object.assign(PROVIDERS.claude, original.claude);
  }
});

test("a burn is asked for only with bodyweights, under its own schema file", () => {
  assert.notEqual(WORKOUT_BURN_TASK.name, WORKOUT_TASK.name);
  assert.equal("burn" in WORKOUT_TASK.schema.properties, false);
  assert.deepEqual(WORKOUT_BURN_TASK.schema.required, [...WORKOUT_TASK.schema.required, "burn"]);
  assert.ok(WORKOUT_INSTRUCTIONS.endsWith("Output only the required JSON."));
  assert.ok(WORKOUT_BURN_INSTRUCTIONS.endsWith("Output only the required JSON."));
  assert.ok(WORKOUT_BURN_INSTRUCTIONS.includes("MET x 3.5 x bodyweight in kg / 200 per minute"));
  assert.equal(WORKOUT_INSTRUCTIONS.includes("burn"), false);
});

test("each athlete's burn is whole kcal or null, and a draft without one is not a burn answer", () => {
  const burned = { ...whole, burn: { hippos: 180, gators: null } };
  assert.deepEqual(WORKOUT_BURN_TASK.clean(burned), burned);
  assert.equal(WORKOUT_BURN_TASK.clean(whole), null);
  assert.equal(WORKOUT_TASK.clean(burned), null);
  for (const hippos of [0, 182.5, 20001, -10, "180"])
    assert.equal(WORKOUT_BURN_TASK.clean({ ...whole, burn: { hippos, gators: null } }), null, String(hippos));
});

test("the estimator is told each selected athlete's weight, or that there is none", () => {
  assert.equal(bodyweightLine(["hippos", "gators"], { hippos: 82.345, gators: 64 }),
    "Bodyweight on the session's day: hippos 82.3 kg, gators 64 kg.");
  assert.equal(bodyweightLine(["gators"], {}), "Bodyweight on the session's day: gators not given.");
  assert.equal(bodyweightLine(["hippos", "gators"], { hippos: 0, gators: "heavy" }),
    "Bodyweight on the session's day: hippos not given, gators not given.");
  assert.equal(bodyweightLine(["hippos"], { hippos: 900 }), "Bodyweight on the session's day: hippos not given.");
});

test("two numbers joined by x are reps x weight, and three are sets x reps x weight", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("Two numbers are reps x weight, one set"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("Three numbers are sets x reps x weight"));
  assert.equal(WORKOUT_INSTRUCTIONS.includes("sets first, reps second"), false);
  assert.equal(WORKOUT_INSTRUCTIONS.includes("above 50"), false);
});

test("a pull-up with no weight stated reads sets x reps, unweighted", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("whatever the lift but Pull-up"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("pull-ups 3x8 is 3 sets of 8 reps at kg 0"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("whatever order the rest of the description keeps"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("pull-ups 3x8x25 is 3 sets of 8 reps at 25"));
  assert.ok(WORKOUT_BURN_INSTRUCTIONS.includes("pull-ups 3x8 is 3 sets of 8 reps at kg 0"));
});

test("a pair past 30 reps reads the other way, and a description keeps the order it shows", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("two numbers never read as more than 30 reps when the other order gives 30 or fewer: 70x4 is 1 set of 4 reps at 70"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("a description keeps one order"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("20x10 is 1 set of 10 reps at 20, each in the unit a weight without one takes"));
  assert.equal(WORKOUT_INSTRUCTIONS.includes("whatever their size"), false);
});

test("three numbers led by a largest first past 10 sets read weight x sets x reps", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("three numbers never read as more than 10 sets when the first is the largest"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("30x7x8 is 7 sets of 8 reps at 30"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("4x20x15 stays 4 sets of 20 reps at 15"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("30 kg x 7 x 8 is 7 sets of 8 reps at 30 kg"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("with 30x7x8 in the description, 8x3x5 is 3 sets of 5 reps at 8"));
});

test("a unit stated for the session is every weight's unit but not which number is the weight", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("the unit the description states for the whole session, such as all kg"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("never says which number is the weight"));
});

test("a failed set counts the rep it failed and ticks failed, never dropping that rep", () => {
  assert.ok(WORKOUT_INSTRUCTIONS.includes("its reps count every rep tried, the failed one included, never only the reps made"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("got 2 then failed the third are each reps 3 with failed true"));
  assert.ok(WORKOUT_INSTRUCTIONS.includes("When the sets differed in weight or reps, or any set failed, list every set"));
  const set = WORKOUT_TASK.schema.properties.lifts.items.properties.hippos.properties.detail.items;
  assert.deepEqual(set.required, ["kg", "reps", "failed"]);
});

test("a burn worked out again after an edit is its own task, answering the burn alone", () => {
  assert.equal(BURN_TASK.name, "burn");
  assert.deepEqual(BURN_TASK.schema.required, ["burn", "assumptions"]);
  assert.ok(BURN_INSTRUCTIONS.endsWith("Output only the required JSON."));
  assert.ok(BURN_INSTRUCTIONS.includes("MET x 3.5 x bodyweight in kg / 200 per minute"));
  // The edited workout is what was done, and the old figure is never reused.
  assert.ok(BURN_INSTRUCTIONS.includes("the JSON wins"));
  assert.ok(BURN_INSTRUCTIONS.includes("never reuse it"));
  const answer = { burn: { hippos: 310, gators: null }, assumptions: "Hippos 310 kcal: MET 6, 40 min, 80 kg." };
  assert.deepEqual(BURN_TASK.clean(answer), answer);
  // A whole draft, a fractional figure or a missing working is not a burn answer.
  assert.equal(BURN_TASK.clean({ ...whole, burn: answer.burn }), null);
  assert.equal(BURN_TASK.clean({ ...answer, burn: { hippos: 310.5, gators: null } }), null);
  assert.equal(BURN_TASK.clean({ burn: answer.burn }), null);
});

test("the edited workout is sent for each selected athlete, with what was described when held", () => {
  const hippos = { category: "Tennis", seconds: 2700, segments: [], lifts: [], notes: "" };
  assert.equal(burnDescription(["hippos"], { hippos }, "  Tennis for an hour  "),
    `Workouts as logged:\n${JSON.stringify({ hippos })}\n\nDescribed before it was filled in:\nTennis for an hour`);
  // Only the selected athletes' workouts are sent.
  assert.ok(burnDescription(["hippos"], { hippos, gators: hippos }, undefined).endsWith("\nnothing"));
  assert.equal(burnDescription(["hippos"], { hippos, gators: hippos }, undefined).includes("gators"), false);
  for (const workouts of [undefined, null, [hippos], { gators: hippos }, { hippos: "Tennis" }, { hippos: [] }])
    assert.equal(burnDescription(["hippos"], workouts, ""), null, JSON.stringify(workouts));
});
