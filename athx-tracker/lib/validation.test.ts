import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateRequestSchema,
  estimateSchema,
  recordSchema,
  requestChangeSchema,
  settingsSchema,
  workoutSchema,
} from "./validation.ts";

const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

const workout = (over: Record<string, unknown> = {}) => ({
  id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234",
  kind: "workout", athlete: "gators", day: "2026-10-22",
  title: "Session", category: "MetCon", seconds: 1800, notes: "",
  segments: [], fatigue: 10, transition: 0, goal: null,
  context: "pairs", lifts: [], ...over,
});

const station = (over: Record<string, unknown> = {}) => ({
  name: "Opening row", unit: "cal", completed: 40, target: 40, seconds: 120, ...over,
});

test("a session may be logged without an elapsed time", () => {
  assert.ok(ok(workoutSchema, workout({ seconds: 0 })));
  assert.ok(!ok(workoutSchema, workout({ seconds: -1 })), "negative is not absent");
  assert.ok(!ok(workoutSchema, workout({ seconds: 90000 })), "over a day");
});

test("a typed burn is whole calories above zero, and optional", () => {
  assert.ok(ok(workoutSchema, workout({ category: "Other", kcal: 412 })));
  assert.ok(ok(workoutSchema, workout({ category: "Other" })), "older sessions have none");
  for (const kcal of [0, -5, 412.5, 20001])
    assert.ok(!ok(workoutSchema, workout({ category: "Other", kcal })), `${kcal}`);
});

test("a station may record work without a time", () => {
  assert.ok(
    ok(workoutSchema, workout({ seconds: 0, segments: [station({ seconds: 0 })] })),
    "reps you did not time are still reps you did",
  );
});

test("a station may say it was done on its own, and never that it was not", () => {
  assert.ok(ok(workoutSchema, workout({ category: "Mixed", segments: [station({ standalone: true })] })));
  assert.ok(!ok(workoutSchema, workout({ category: "Mixed", segments: [station({ standalone: false })] })));
});

test("a station time still needs work to go with it", () => {
  assert.ok(
    !ok(workoutSchema, workout({ segments: [station({ completed: 0, seconds: 30 })] })),
    "a pace needs both halves",
  );
});

test("stations cannot outlast the workout they belong to", () => {
  assert.ok(!ok(workoutSchema, workout({ seconds: 100, segments: [station({ seconds: 500 })] })));
  assert.ok(ok(workoutSchema, workout({ seconds: 500, segments: [station({ seconds: 100 })] })));
});

test("with no elapsed time there is nothing for stations to exceed", () => {
  assert.ok(
    ok(workoutSchema, workout({ seconds: 0, segments: [station({ seconds: 500 })] })),
    "the check applies only when a time was given",
  );
});

test("completed work cannot exceed its target", () => {
  assert.ok(!ok(workoutSchema, workout({ segments: [station({ completed: 50, target: 40 })] })));
});

test("every session type the form offers is accepted", () => {
  for (const category of ["Strength", "Endurance", "MetCon", "Solidcore", "Tennis", "Other"]) {
    assert.ok(ok(workoutSchema, workout({ category })), category);
  }
  // Saved before YTW became a lift. The journal still has to open it.
  assert.ok(ok(workoutSchema, workout({ category: "YTW" })));
  assert.ok(!ok(workoutSchema, workout({ category: "Pilates" })));
});

test("dates must be real days", () => {
  assert.ok(!ok(recordSchema, workout({ day: "2026-02-30" })), "February has no 30th");
  assert.ok(!ok(recordSchema, workout({ day: "2026-13-01" })), "no month 13");
  assert.ok(!ok(recordSchema, workout({ day: "22-10-2026" })), "wrong order");
  assert.ok(ok(recordSchema, workout({ day: "2028-02-29" })), "2028 is a leap year");
});

test("unknown fields are refused rather than quietly stored", () => {
  assert.ok(!ok(recordSchema, workout({ sneaky: "value" })));
});

test("a meal needs an athlete who eats", () => {
  const meal = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234", kind: "meal", athlete: "gators",
    day: "2026-10-22", name: "Oats", meal: "Breakfast",
    macros: { calories: 370, protein: 20, carbs: 50, fat: 10 },
    source: "manual", assumptions: "",
  };
  assert.ok(ok(recordSchema, meal));
  assert.ok(!ok(recordSchema, { ...meal, athlete: "team" }), "team does not eat");
  assert.ok(ok(recordSchema, { ...meal, source: "queued" }), "queued is a real source");
  assert.ok(!ok(recordSchema, { ...meal, macros: { ...meal.macros, protein: -1 } }));
});

test("an energy check-in is a whole number from 1 to 10, for one athlete at breakfast, lunch or dinner", () => {
  const checkIn = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234",
    kind: "energy", athlete: "hippos", day: "2026-10-22", time: "07:45", level: 7,
  };
  assert.ok(ok(recordSchema, checkIn));
  assert.ok(ok(recordSchema, { ...checkIn, level: 1 }));
  assert.ok(ok(recordSchema, { ...checkIn, level: 10 }));
  assert.ok(ok(recordSchema, { ...checkIn, time: undefined }), "the time of day is optional");
  for (const timing of ["Breakfast", "Lunch", "Dinner"]) assert.ok(ok(recordSchema, { ...checkIn, timing }));
  assert.ok(ok(recordSchema, { ...checkIn, timing: undefined }), "one from before timings has none");
  assert.ok(!ok(recordSchema, { ...checkIn, timing: "Snack" }), "energy has no snack");
  assert.ok(!ok(recordSchema, { ...checkIn, timing: "breakfast" }));
  assert.ok(!ok(recordSchema, { ...checkIn, level: 0 }));
  assert.ok(!ok(recordSchema, { ...checkIn, level: 11 }));
  assert.ok(!ok(recordSchema, { ...checkIn, level: 6.5 }), "whole numbers only");
  assert.ok(!ok(recordSchema, { ...checkIn, athlete: "team" }), "energy is one person's");
  assert.ok(!ok(recordSchema, { ...checkIn, note: "tired" }), "unknown fields are refused");
});

test("a request is the pair's idea, and nothing else", () => {
  const request = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234",
    kind: "request", athlete: "team", day: "2026-10-22", time: "21:05",
    text: "Show the keybinds in Setup",
  };
  assert.ok(ok(recordSchema, request));
  assert.ok(ok(recordSchema, { ...request, done: true }));
  assert.ok(ok(recordSchema, { ...request, time: undefined }), "the time of day is optional");
  assert.ok(ok(recordSchema, { ...request, text: "  padded  " }), "surrounding space is not part of it");
  assert.ok(!ok(recordSchema, { ...request, athlete: "hippos" }), "an idea is not one person's");
  assert.ok(!ok(recordSchema, { ...request, text: "   " }), "blank is not an idea");
  assert.ok(!ok(recordSchema, { ...request, text: "x".repeat(501) }));
  assert.ok(!ok(recordSchema, { ...request, done: false }));
  assert.ok(!ok(recordSchema, { ...request, note: "later" }), "unknown fields are refused");
});

test("settings saved before bodyweight existed still parse", () => {
  const legacy = {
    eventDate: "2027-08-28", eventName: "ATHX New York", weeklyTarget: 4,
    weightUnit: "lb",
    targets: {
      hippos: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      gators: { calories: 2500, protein: 165, carbs: 280, fat: 80 },
    },
  };
  const parsed = settingsSchema.safeParse(legacy);
  assert.ok(parsed.success, "a missing bodyweight must not lock anyone out");
  assert.deepEqual(parsed.data!.bodyweight, { hippos: 0, gators: 0 });
});

test("the weekly target is days, so an older target above 7 saves as 7 instead of blocking every save", () => {
  const settings = (weeklyTarget: number) => ({
    eventDate: "2027-08-28", eventName: "ATHX", weeklyTarget, weightUnit: "lb",
    targets: {
      hippos: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      gators: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    },
  });
  assert.equal(settingsSchema.parse(settings(4)).weeklyTarget, 4);
  assert.equal(settingsSchema.parse(settings(7)).weeklyTarget, 7);
  assert.equal(settingsSchema.parse(settings(10)).weeklyTarget, 7);
  assert.ok(!ok(settingsSchema, settings(0)));
  assert.ok(!ok(settingsSchema, settings(22)));
});

test("settings reject nonsense bodyweights", () => {
  const base = settingsSchema.parse({
    eventDate: "2027-08-28", eventName: "ATHX", weeklyTarget: 4, weightUnit: "lb",
    targets: {
      hippos: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      gators: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    },
  });
  assert.ok(ok(settingsSchema, { ...base, bodyweight: { hippos: 0, gators: 84 } }));
  assert.ok(!ok(settingsSchema, { ...base, bodyweight: { hippos: -1, gators: 84 } }));
  assert.ok(!ok(settingsSchema, { ...base, bodyweight: { hippos: 0, gators: 900 } }));
});

test("a lift's boxes left blank save as 0: unweighted, or no sets or reps recorded", () => {
  assert.ok(ok(workoutSchema, workout({
    category: "Strength",
    lifts: [
      { name: "Pull-up", kg: 0, sets: 3, reps: 8 },
      { name: "Dumbbell row", kg: 27.2, sets: 3, reps: 0 },
      { name: "Deadlift", kg: 140, sets: 0, reps: 0 },
      { name: "Back squat", kg: 100, sets: 1, reps: 0, detail: [{ kg: 60, reps: 5 }, { kg: 100, reps: 0 }] },
    ],
  })));
  assert.ok(!ok(workoutSchema, workout({ category: "Strength", lifts: [{ name: "Pull-up", kg: 0, sets: -1, reps: 8 }] })));
});

test("a lift can list each set, and the summary has to be the heaviest", () => {
  const varied = {
    name: "Back squat", kg: 100, sets: 2, reps: 1,
    detail: [{ kg: 60, reps: 5 }, { kg: 80, reps: 3 }, { kg: 100, reps: 1 }, { kg: 100, reps: 1 }],
  };
  assert.ok(ok(workoutSchema, workout({ category: "Strength", lifts: [varied] })));
  assert.ok(ok(workoutSchema, workout({
    category: "Strength",
    lifts: [{ name: "Back squat", kg: 100, sets: 3, reps: 5 }],
  })), "a lift from before sets could differ still parses");
  assert.ok(!ok(workoutSchema, workout({
    category: "Strength",
    lifts: [{ ...varied, kg: 60, sets: 4, reps: 5 }],
  })), "the summary cannot describe the warm-up");
  assert.ok(!ok(workoutSchema, workout({
    category: "Strength",
    lifts: [{ ...varied, detail: [] }],
  })));
  assert.ok(ok(workoutSchema, workout({
    category: "Strength",
    lifts: [{
      name: "Back squat", kg: 100, sets: 2, reps: 5,
      detail: [{ kg: 100, reps: 5 }, { kg: 100, reps: 5, failed: true }],
    }],
  })), "a failed final rep is part of that set");
  assert.ok(!ok(workoutSchema, workout({
    category: "Strength",
    lifts: [{
      name: "Back squat", kg: 100, sets: 1, reps: 5,
      detail: [{ kg: 100, reps: 5, failed: false }],
    }],
  })), "a completed final rep is omitted, not stored as false");
});

test("the schema cannot permit a record the server would refuse to read", () => {
  // readBody stops at 64 KB. These two limits were set in different files on
  // different days and nothing connects them, so if a max length is raised
  // later the save fails as "Request too large" with nothing on the form
  // looking wrong. This is the thread between them.
  const MAX_BODY_BYTES = 96_000;
  const fill = (n: number, c: string) => c.repeat(n);

  const biggestWorkout = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234",
    kind: "workout", athlete: "gators", day: "2026-10-22",
    title: fill(120, "T"), category: "Other", customCategory: fill(60, "C"),
    seconds: 86400, notes: fill(2000, "N"),
    segments: Array.from({ length: 30 }, () => ({
      name: fill(100, "S"), unit: "reps", completed: 30, target: 30, seconds: 120,
    })),
    fatigue: 50, transition: 3600, goal: 86400, context: "pairs",
    lifts: Array.from({ length: 30 }, () => ({
      name: fill(80, "L"), kg: 1000, sets: 50, reps: 100,
      detail: Array.from({ length: 50 }, () => ({ kg: 1000, reps: 100, failed: true })),
    })),
  };

  const biggestMeal = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1235",
    kind: "meal", athlete: "gators", day: "2026-10-22",
    name: fill(300, "M"), meal: "Lunch",
    macros: { calories: 20000, protein: 2000, carbs: 3000, fat: 0 },
    source: "grok", assumptions: fill(3000, "A"),
    estimatedFrom: { key: fill(32, "f"), confidence: "medium", replied: true },
  };

  // The sizes above are the schema's limits, so these prove they still are.
  // Raise one and this fails here, where the reason it matters is written down,
  // rather than later as a save that will not go through.
  const over = (record: object, patch: object) =>
    recordSchema.safeParse({ ...record, ...patch }).success;
  assert.ok(!over(biggestWorkout, { title: fill(121, "T") }), "title limit moved");
  assert.ok(!over(biggestWorkout, { notes: fill(2001, "N") }), "notes limit moved");
  assert.ok(
    !over(biggestWorkout, { customCategory: fill(61, "C") }),
    "custom category limit moved",
  );
  assert.ok(
    !over(biggestWorkout, {
      segments: [
        ...biggestWorkout.segments,
        { name: "x", unit: "reps", completed: 1, target: 1, seconds: 1 },
      ],
    }),
    "station count limit moved",
  );
  assert.ok(
    !over(biggestWorkout, {
      lifts: [...biggestWorkout.lifts, { name: "x", kg: 1, sets: 1, reps: 1 }],
    }),
    "lift count limit moved",
  );
  assert.ok(!over(biggestMeal, { name: fill(301, "M") }), "meal name limit moved");
  assert.ok(
    !over(biggestMeal, { assumptions: fill(3001, "A") }),
    "assumptions limit moved",
  );

  for (const [what, record] of [
    ["workout", biggestWorkout],
    ["meal", biggestMeal],
  ] as const) {
    assert.ok(
      recordSchema.safeParse(record).success,
      `the largest legal ${what} must actually be legal`,
    );
    const bytes = Buffer.byteLength(JSON.stringify(record));
    assert.ok(
      bytes < MAX_BODY_BYTES,
      `the largest legal ${what} is ${bytes} bytes, past the ${MAX_BODY_BYTES} the server reads`,
    );
  }
});

test("the app and the estimator describe an estimate the same way", async () => {
  // The estimator ships on its own and states this shape as JSON Schema, so it
  // cannot import anything from here. Nothing kept the two in step, which is
  // how the direct API path spent a while asking a different question from the
  // one the estimator was asking.
  //
  // Not a literal specifier. `next build` typechecks this file, and the image
  // is built from athx-tracker/ alone. A literal import of the estimator is
  // outside that context, so the publish failed and the site stayed on the
  // previous image. The test runner still loads the real module; only the
  // type checker is kept from following it out of the image. The estimator
  // only refuses to start when it is run directly, so this import does not
  // need a token of its own.
  const estimatorModule = "../../estimator/server.mjs";
  const { SCHEMA, INSTRUCTIONS } = (await import(estimatorModule)) as {
    INSTRUCTIONS: string;
    SCHEMA: {
      required: string[];
      properties: Record<
        "calories" | "protein" | "carbs" | "fat" | "fiber" | "alcohol",
        { maximum: number }
      > & { confidence: { enum: string[] } };
    };
  };
  const { foodFormat, grokRequest } = await import("./grok.ts");
  assert.equal(
    grokRequest("one banana", "grok-4.7").instructions,
    INSTRUCTIONS,
    "the direct API and the estimator ask different questions",
  );

  assert.deepEqual(
    SCHEMA.required,
    foodFormat.schema.required,
    "the two JSON schemas require different fields",
  );

  const base = {
    name: "x", assumptions: "", confidence: "low",
    calories: 0, protein: 0, carbs: 0, fat: 0,
  };
  for (const field of ["calories", "protein", "carbs", "fat"] as const) {
    const ceiling = SCHEMA.properties[field].maximum;
    assert.equal(
      ceiling,
      foodFormat.schema.properties[field].maximum,
      `${field}: the two JSON schemas disagree`,
    );
    assert.ok(
      estimateSchema.safeParse({ ...base, [field]: ceiling }).success,
      `${field}: the app rejects what the estimator is allowed to send`,
    );
    assert.ok(
      !estimateSchema.safeParse({ ...base, [field]: ceiling + 1 }).success,
      `${field}: the app accepts more than the estimator may send`,
    );
  }

  assert.deepEqual(
    SCHEMA.properties.confidence.enum,
    foodFormat.schema.properties.confidence.enum,
    "the two offer different confidences",
  );
  for (const level of SCHEMA.properties.confidence.enum) {
    assert.ok(
      estimateSchema.safeParse({ ...base, confidence: level }).success,
      `the app rejects confidence "${level}", which the estimator may send`,
    );
  }

  for (const field of ["fiber", "alcohol"] as const) {
    assert.equal(
      SCHEMA.properties[field].maximum,
      foodFormat.schema.properties[field].maximum,
      `${field}: the two JSON schemas disagree`,
    );
  }
  const fiberCeiling = SCHEMA.properties.fiber.maximum;
  assert.ok(
    estimateSchema.safeParse({ ...base, carbs: fiberCeiling, fiber: fiberCeiling }).success,
    "fiber at the carb ceiling must be legal",
  );
  assert.ok(
    !estimateSchema.safeParse({ ...base, carbs: fiberCeiling, fiber: fiberCeiling + 1 }).success,
    "fiber past its ceiling must be refused",
  );
  assert.ok(
    !estimateSchema.safeParse({ ...base, carbs: 10, fiber: 11 }).success,
    "fiber above total carbs must be refused",
  );
});

test("a shared meal is asked the same question, dish by dish, on either path", async () => {
  const estimatorModule = "../../estimator/server.mjs";
  const { DISH_INSTRUCTIONS, DISH_SCHEMA } = (await import(estimatorModule)) as {
    DISH_INSTRUCTIONS: string;
    DISH_SCHEMA: { required: string[]; properties: { dishes: { items: { required: string[] } } } };
  };
  const { dishFormat, grokRequest } = await import("./grok.ts");
  const request = grokRequest("pizza, salad", "grok-4.7", { dishes: true });
  assert.equal(request.instructions, DISH_INSTRUCTIONS, "the direct API and the estimator ask different questions");
  assert.equal(request.text.format, dishFormat);
  assert.deepEqual(DISH_SCHEMA.required, dishFormat.schema.required);
  assert.deepEqual(
    DISH_SCHEMA.properties.dishes.items.required,
    dishFormat.schema.properties.dishes.items.required,
  );
  // A meal for one is asked as it always was.
  assert.equal(grokRequest("banana", "grok-4.7").text.format.schema.required.includes("dishes"), false);
});

test("an estimate's dishes are each an estimate, and a meal holds twenty at most", () => {
  const answer = {
    name: "Pizza", calories: 880, protein: 36, carbs: 100, fat: 30, fiber: 6, alcohol: 0,
    assumptions: "", confidence: "medium",
  };
  const meal = { ...answer, name: "Dinner", dishes: [answer, { ...answer, name: "Salad" }] };
  assert.ok(estimateSchema.safeParse(meal).success);
  assert.ok(estimateSchema.safeParse(answer).success, "a meal for one has none");
  assert.ok(!estimateSchema.safeParse({ ...meal, dishes: [] }).success);
  assert.ok(!estimateSchema.safeParse({ ...meal, dishes: [{ ...answer, fiber: 101 }] }).success, "fiber above a dish's carbs");
  assert.ok(!estimateSchema.safeParse({ ...meal, dishes: [{ ...answer, calories: 20001 }] }).success);
  assert.ok(!estimateSchema.safeParse({ ...meal, dishes: Array.from({ length: 21 }, () => answer) }).success);

  assert.ok(estimateRequestSchema.safeParse({ description: "pizza, salad", dishes: ["pizza", "salad"] }).success);
  assert.ok(!estimateRequestSchema.safeParse({ description: "pizza, salad", dishes: [] }).success);
  assert.ok(!estimateRequestSchema.safeParse({ description: "pizza", dishes: ["x".repeat(2001), "y".repeat(2000)] }).success);
  assert.ok(!estimateRequestSchema.safeParse({ description: "pizza", dishes: Array.from({ length: 21 }, () => "pie") }).success);
});

test("a time of day is optional, and only a real clock time is kept", () => {
  assert.ok(ok(workoutSchema, workout()));
  assert.ok(ok(workoutSchema, workout({ time: "07:45" })));
  assert.ok(ok(workoutSchema, workout({ time: "23:59" })));
  for (const time of ["24:00", "7:45", "07:60", "", "noon"])
    assert.ok(!ok(workoutSchema, workout({ time })), time);
});

test("a weigh-in is a journal entry with a sensible weight for one athlete", () => {
  const weighIn = (over: Record<string, unknown> = {}) => ({
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234", kind: "bodyweight", athlete: "gators",
    day: "2026-10-22", kg: 83.9, ...over,
  });
  assert.ok(ok(recordSchema, weighIn()));
  assert.ok(ok(recordSchema, weighIn({ time: "06:30" })));
  assert.ok(!ok(recordSchema, weighIn({ athlete: "team" })));
  assert.ok(!ok(recordSchema, weighIn({ kg: 0 })));
  assert.ok(!ok(recordSchema, weighIn({ kg: 900 })));
  assert.ok(!ok(recordSchema, weighIn({ note: "after coffee" })));
});

test("settings from before dated targets, heights and birth years parse with nothing given", () => {
  const parsed = settingsSchema.parse({
    eventDate: "2027-08-28", eventName: "ATHX", weeklyTarget: 4, weightUnit: "lb",
    targets: {
      hippos: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      gators: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    },
  });
  assert.deepEqual(parsed.targetHistory, { hippos: [], gators: [] });
  assert.deepEqual(parsed.height, { hippos: 0, gators: 0 });
  assert.deepEqual(parsed.birthYear, { hippos: 0, gators: 0 });
  const macros = { calories: 2000, protein: 140, carbs: 200, fat: 70 };
  assert.ok(ok(settingsSchema, {
    ...parsed,
    height: { hippos: 165, gators: 180 },
    birthYear: { hippos: 1996, gators: 0 },
    targetHistory: { hippos: [{ until: "2026-10-21", macros }], gators: [] },
  }));
  assert.ok(!ok(settingsSchema, { ...parsed, birthYear: { hippos: 96, gators: 0 } }));
  assert.ok(!ok(settingsSchema, { ...parsed, height: { hippos: 400, gators: 0 } }));
  assert.ok(!ok(settingsSchema, { ...parsed, targetHistory: { hippos: [{ until: "yesterday", macros }], gators: [] } }));
});

test("a meal keeps the key of the words it was estimated from, but not while it waits for its estimate", () => {
  const meal = {
    id: "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234", kind: "meal", athlete: "gators", day: "2026-12-01",
    name: "Oats", meal: "Breakfast", macros: { calories: 400, protein: 20, carbs: 60, fat: 9 },
    source: "grok", assumptions: "",
  };
  const from = { key: "0123456789abcdef0123456789abcdef", confidence: "medium" };
  assert.ok(ok(recordSchema, { ...meal, estimatedFrom: from }));
  assert.ok(ok(recordSchema, { ...meal, source: "manual", estimatedFrom: { ...from, replied: true } }));
  assert.ok(!ok(recordSchema, { ...meal, source: "queued", estimatedFrom: from }));
  assert.ok(!ok(recordSchema, { ...meal, estimatedFrom: { ...from, key: "not a key" } }));
  assert.ok(!ok(recordSchema, { ...meal, estimatedFrom: { ...from, replied: false } }));
  assert.ok(!ok(recordSchema, { ...meal, estimatedFrom: { ...from, words: "oats" } }));
});

test("an estimate can ask to skip a past meal described the same way", () => {
  assert.ok(ok(estimateRequestSchema, { description: "oats", fresh: true }));
  assert.ok(!ok(estimateRequestSchema, { description: "oats", fresh: false }));
});

test("a request's change is its wording, whether it is done, or both, and nothing else", () => {
  const id = "3f1a5f2e-9c4b-4d7a-8e21-6b0c9d5a1234";
  assert.ok(ok(requestChangeSchema, { id, text: "New wording" }));
  assert.ok(ok(requestChangeSchema, { id, done: false }));
  assert.ok(ok(requestChangeSchema, { id, text: "New wording", done: true }));
  assert.equal(requestChangeSchema.parse({ id, text: "  padded  " }).text, "padded");
  assert.ok(!ok(requestChangeSchema, { id }));
  assert.ok(!ok(requestChangeSchema, { id, text: "   " }));
  assert.ok(!ok(requestChangeSchema, { id, text: "x".repeat(501) }));
  assert.ok(!ok(requestChangeSchema, { id, day: "2026-12-01", text: "x" }));
  assert.ok(!ok(requestChangeSchema, { id: "not-an-id", done: true }));
});
