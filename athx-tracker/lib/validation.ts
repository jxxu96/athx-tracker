import { z } from "zod";
import { CONVERSATION_LIMIT, FOOD_NOTES_LIMIT, MAX_REPLIES, REPLY_LIMIT } from "./estimate-conversation.ts";
import {
  DEFAULT_SETTINGS,
  ENERGY_MAX,
  ENERGY_MIN,
  ENERGY_TIMINGS,
  REQUEST_TEXT_LIMIT,
  MEAL_TEMPLATE_GRAMS_LIMIT,
  MEAL_TEMPLATE_ITEM_LIMIT,
  MEAL_TEMPLATE_ITEMS,
  MEAL_TEMPLATE_LIMIT,
  MEAL_TEMPLATE_NAME_LIMIT,
  VOLUME_UNITS,
  isClockTime,
  liftTop,
} from "./domain.ts";
import { TARGET_HISTORY_LIMIT } from "./targets.ts";
import { PHOTO_CHARS, PHOTO_LIMIT, PHOTO_TYPE, isJpegData } from "./meal-photos.ts";
import { INTAKE_CEILINGS } from "./intake.ts";
import { REPEAT_KEY } from "./repeat-meal.ts";
const finite = z.number().finite().nonnegative();
export const macroSchema = z.object({
  calories: finite.max(20000), protein: finite.max(2000), carbs: finite.max(3000), fat: finite.max(2000),
}).strict();
/** Meal macros only. Daily targets stay on macroSchema, which has no ethanol or fiber. */
const mealMacroSchema = macroSchema.extend({
  alcohol: finite.max(500).default(0),
  /** Dietary fiber, already included in carbs. Older meals omit it. */
  fiber: finite.max(3000).default(0),
}).strict();
/**
 * Sodium, sugar, caffeine, fruit and vegetables, kept for trends and not
 * shown (`lib/intake.ts`). Each optional, and one that does not read drops
 * the intake rather than the meal or the estimate it came with.
 */
const intakeSchema = z.object({
  sodium: finite.max(INTAKE_CEILINGS.sodium).optional(),
  sugar: finite.max(INTAKE_CEILINGS.sugar).optional(),
  caffeine: finite.max(INTAKE_CEILINGS.caffeine).optional(),
  fruit: finite.max(INTAKE_CEILINGS.fruit).optional(),
  vegetables: finite.max(INTAKE_CEILINGS.vegetables).optional(),
}).strict().optional().catch(undefined);
function rejectFiberAboveCarbs(
  macros: { fiber: number; carbs: number },
  context: z.RefinementCtx,
  path: (string | number)[],
) {
  if (macros.fiber > macros.carbs) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "Fiber is part of total carbs, so it cannot be higher.",
    });
  }
}
export const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v;
}, "Invalid calendar date");
const base = { id: z.string().uuid(), day: daySchema };
/** Optional, so entries saved before times of day existed still parse. */
const time = z.string().refine(isClockTime, "Write the time as HH:MM").optional();
export const workoutSchema = z.object({
  ...base, kind: z.literal("workout"), athlete: z.enum(["hippos", "gators", "team"]),
  time,
  title: z.string().trim().min(1).max(120),
  category: z.enum(["Strength", "Endurance", "MetCon", "Mixed", "Solidcore", "Tennis", "YTW", "Other"]),
  // Defaulted, so sessions written before Other could be named still parse.
  customCategory: z.string().trim().max(60).default(""),
  seconds: finite.max(86400), notes: z.string().max(2000),
  segments: z.array(z.object({
    name: z.string().trim().min(1).max(100), unit: z.enum(VOLUME_UNITS),
    completed: finite, target: finite.positive(), seconds: finite.max(86400),
    // Optional, so stations saved before parts and loads existed still parse.
    block: z.enum(["metcon", "endurance"]).optional(),
    kg: finite.positive().max(1000).optional(),
    standalone: z.literal(true).optional(),
  }).strict().refine(s => s.completed <= s.target, "Completed volume exceeds target")
    .refine(s => s.completed > 0 || s.seconds === 0, "A station time needs completed work with it")).max(30),
  fatigue: finite.max(50), transition: finite.max(3600), goal: finite.positive().max(86400).nullable(),
  context: z.enum(["solo", "pairs"]),
  // A box left blank saves as 0: no weight is unweighted, and no sets or reps
  // are none recorded.
  lifts: z.array(z.object({
    name: z.string().min(1).max(80),
    kg: finite.max(1000),
    sets: z.number().int().min(0).max(50),
    reps: z.number().int().min(0).max(100),
    // Omitted when every set was the same, so older sessions still parse.
    detail: z.array(z.object({
      kg: finite.max(1000),
      reps: z.number().int().min(0).max(100),
      /** The final rep of this set was failed. Omitted when it was completed. */
      failed: z.literal(true).optional(),
    }).strict()).min(1).max(50).optional(),
  }).strict().superRefine((lift, context) => {
    if (!lift.detail) return;
    const top = liftTop(lift.detail);
    if (lift.kg !== top.kg || lift.sets !== top.sets || lift.reps !== top.reps) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The lift summary has to be its heaviest sets.",
      });
    }
  })).max(30),
  capHit: z.boolean().optional(),
  // Optional, so sessions saved before a burn could be typed still parse.
  kcal: z.number().int().positive().max(20000).optional(),
  kcalSource: z.literal("ai").optional(),
}).strict().refine(w => w.seconds === 0 || w.segments.reduce((n,s) => n+s.seconds,0) <= w.seconds + 1, "Station times exceed elapsed workout time")
  .refine(w => w.kcalSource === undefined || w.kcal !== undefined, "Only a burn can say where it came from");
const mealItemsSchema = z.array(z.object({
  name: z.string().trim().min(1).max(MEAL_TEMPLATE_ITEM_LIMIT),
  grams: finite.max(MEAL_TEMPLATE_GRAMS_LIMIT),
  nutrition: z.object({
    grams: finite.max(MEAL_TEMPLATE_GRAMS_LIMIT),
    macros: mealMacroSchema,
    count: z.number().finite().positive().max(1000).optional(),
  }).strict().optional(),
  // Read from templates saved while options were ticked off; never written now.
  off: z.literal(true).optional(),
}).strict()).min(1).max(MEAL_TEMPLATE_ITEMS);
export const mealSchema = z.object({
  ...base, kind: z.literal("meal"), athlete: z.enum(["hippos", "gators"]),
  time,
  name: z.string().trim().min(1).max(300),
  meal: z.enum(["Breakfast","Lunch","Dinner","Snack","Alcohol"]),
  macros: mealMacroSchema,
  source: z.enum(["manual","grok","queued"]), assumptions: z.string().max(3000),
  items: mealItemsSchema.optional(),
  // Optional, so meals saved before the answer named its model still parse.
  estimator: z.enum(["codex", "claude", "grok", "average"]).optional(),
  photoSet: z.string().uuid().optional(),
  // Optional: meals typed by hand, and those saved before intake, have none.
  intake: intakeSchema,
  // Optional: only a whole meal estimated from words alone has one.
  estimatedFrom: z.object({
    key: z.string().regex(REPEAT_KEY),
    confidence: z.enum(["low", "medium", "high"]),
    replied: z.literal(true).optional(),
  }).strict().optional(),
}).strict().superRefine((meal, context) => {
  // Ethanol counts on any sitting: a dinner with wine is still a dinner.
  rejectFiberAboveCarbs(meal.macros, context, ["macros", "fiber"]);
  // A meal still waiting for its estimate has no figures to reuse.
  if (meal.estimatedFrom && meal.source === "queued")
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["estimatedFrom"], message: "A meal waiting for its estimate was not estimated yet." });
  // Photos are held only for the background estimate, which drops them.
  if (meal.photoSet && meal.source !== "queued")
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["photoSet"], message: "Only a meal waiting for its estimate has photos held." });
});
/** One answer for some food: a whole meal, or one dish of a shared one. */
const answerSchema = mealMacroSchema.extend({
  name: z.string().min(1).max(300),
  assumptions: z.string().max(3000),
  confidence: z.enum(["low", "medium", "high"]),
  // An estimator from before intake sends none.
  intake: intakeSchema,
});
/** A shared meal holds this many dishes at most, as the form does. */
export const ESTIMATE_DISH_LIMIT = 20;
/**
 * What an estimator has to come back with, wherever the answer came from. A
 * meal asked for dish by dish also has its dishes, each an answer of its own.
 */
export const estimateSchema = answerSchema.extend({
  dishes: z.array(answerSchema.superRefine((dish, context) => {
    rejectFiberAboveCarbs(dish, context, ["fiber"]);
  })).min(1).max(ESTIMATE_DISH_LIMIT).optional(),
}).superRefine((estimate, context) => {
  rejectFiberAboveCarbs(estimate, context, ["fiber"]);
});
/** One estimator's own answer for a whole meal, which has no dishes. */
const ownAnswerSchema = answerSchema.superRefine((answer, context) => {
  rejectFiberAboveCarbs(answer, context, ["fiber"]);
});
/** One photo of a meal: a JPEG, as base64, of at most 1 MB. */
const photoSchema = z.object({
  type: z.literal(PHOTO_TYPE),
  data: z.string().max(PHOTO_CHARS).refine(isJpegData, "Each photo must be a JPEG of at most 1 MB."),
}).strict();
/** A meal's photos, sent ahead of it when it is saved to be estimated in the background. */
export const queuedPhotosSchema = z.object({
  id: z.string().uuid(),
  images: z.array(photoSchema).min(1).max(PHOTO_LIMIT),
  /** The meals that will point to them: one, or one for each athlete. */
  meals: z.array(z.string().uuid()).min(1).max(2),
}).strict();
/** Keep the latest estimate and every user correction within a bounded request. */
export const estimateRequestSchema = z.object({
  /** Three characters at least, unless there are photos, which can be all there is. */
  description: z.string().trim().max(4000),
  /**
   * Asks for the meal dish by dish, and is how the phone cut it: the
   * estimator keeps these dishes unless one is plainly two, or two one.
   * They come from the description, so together they are no longer than it.
   * Empty only beside photos with no words to cut, when the estimator takes
   * the dishes from the photos.
   */
  dishes: z.array(z.string().trim().min(1).max(4000)).max(ESTIMATE_DISH_LIMIT)
    .refine((dishes) => dishes.join("").length <= 4000, "Too many dishes.").optional(),
  /** Photos of the meal, which the estimate looks at along with the words. */
  images: z.array(photoSchema).min(1).max(PHOTO_LIMIT).optional(),
  /** Estimate it even when a past meal was described the same way. */
  fresh: z.literal(true).optional(),
  refinement: z.object({
    previous: estimateSchema,
    replies: z.array(z.string().trim().min(1).max(REPLY_LIMIT)).min(1).max(MAX_REPLIES)
      .refine((replies) => replies.join("").length <= CONVERSATION_LIMIT, "Conversation is too long."),
    // Each estimator's own last answer for the whole meal, with no dishes.
    byEstimator: z.object({
      codex: ownAnswerSchema.optional(),
      claude: ownAnswerSchema.optional(),
      grok: ownAnswerSchema.optional(),
    }).strict().optional(),
  }).strict().optional(),
}).strict().superRefine((input, context) => {
  if (input.images) return;
  if (input.description.length < 3)
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["description"], message: "Describe the meal in a little more detail." });
  if (input.dishes && !input.dishes.length)
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["dishes"], message: "Name the dishes, or add a photo of them." });
});
/** A weigh-in. The same bounds as the weight Setup held before weigh-ins were dated. */
export const bodyweightSchema = z.object({
  ...base, kind: z.literal("bodyweight"), athlete: z.enum(["hippos", "gators"]),
  time,
  kg: finite.positive().max(500),
}).strict();
/** How someone feels at a timing of a day, a whole number out of 10. */
export const energySchema = z.object({
  ...base, kind: z.literal("energy"), athlete: z.enum(["hippos", "gators"]),
  time,
  // Optional: a phone still holding a check-in from before timings sends it without one.
  timing: z.enum(ENERGY_TIMINGS).optional(),
  level: z.number().int().min(ENERGY_MIN).max(ENERGY_MAX),
}).strict();
/** An idea for the app. The pair's, so it is not filed under one athlete. */
export const requestSchema = z.object({
  ...base, kind: z.literal("request"), athlete: z.literal("team"),
  time,
  text: z.string().trim().min(1).max(REQUEST_TEXT_LIMIT),
  done: z.literal(true).optional(),
}).strict();
export const recordSchema = z.union([workoutSchema, mealSchema, bodyweightSchema, energySchema, requestSchema]);
/**
 * A change to one request, applied to it as the server holds it
 * (`lib/request-change.ts`): its wording, whether it is done, or both.
 */
export const requestChangeSchema = z.object({
  id: z.string().uuid(),
  text: requestSchema.shape.text.optional(),
  done: z.boolean().optional(),
}).strict().refine((change) => change.text !== undefined || change.done !== undefined);
const pastTargetsSchema = z.array(z.object({ until: daySchema, macros: macroSchema }).strict())
  .max(TARGET_HISTORY_LIMIT);
const birthYear = z.union([z.literal(0), z.number().int().min(1900).max(2100)]);
/** Kilograms, like every load. Zero is no target. */
const liftTarget = finite.max(1000);
const liftTargetsSchema = z.object({
  splitJerk: liftTarget, overheadPress: liftTarget,
  // Defaulted, so targets saved before the push press was followed still parse.
  pushPress: liftTarget.default(0),
  backSquat: liftTarget, deadlift: liftTarget,
}).strict();
const mealTemplateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(MEAL_TEMPLATE_NAME_LIMIT),
  meal: z.enum(["Breakfast", "Lunch", "Dinner", "Snack", "Alcohol"]),
  items: mealItemsSchema,
  macros: mealMacroSchema,
  assumptions: z.string().max(3000),
  sourceKey: z.string().max(120).default(""),
  // Optional: kept from the estimate the template was saved from, if any.
  intake: intakeSchema,
}).strict().superRefine((template, context) => {
  rejectFiberAboveCarbs(template.macros, context, ["macros", "fiber"]);
});
export const settingsSchema = z.object({
  eventDate: daySchema, eventName: z.string().trim().min(1).max(100),
  // Days a week, so 7 at most. Older settings could hold up to 21 sessions;
  // they still save, at 7, since unit switches and templates resend them.
  weeklyTarget: z.number().int().min(1).max(21).transform((days) => Math.min(days, 7)), weightUnit: z.enum(["kg","lb"]).default("lb"),
  targets: z.object({ hippos: macroSchema, gators: macroSchema }).strict(),
  // Defaulted, so settings stored before bodyweight existed still parse.
  bodyweight: z.object({ hippos: finite.max(500), gators: finite.max(500) })
    .strict().default({ hippos: 0, gators: 0 }),
  // Defaulted, so settings stored before lift targets existed still parse, and
  // pick up the same targets the app shows for them.
  liftTargets: z.object({ hippos: liftTargetsSchema, gators: liftTargetsSchema })
    .strict().default(DEFAULT_SETTINGS.liftTargets),
  // Metres and seconds, zero for none. Defaulted for older settings. Not
  // strict: goals saved with their own Strength figure, before it followed the
  // lift targets, still parse, and that figure is dropped.
  raceGoals: z.object({ endurance: finite.max(20000), metcon: finite.max(3600) })
    .default({ endurance: 0, metcon: 0 }),
  // Defaulted, so settings stored before food notes existed still parse.
  foodNotes: z.string().max(FOOD_NOTES_LIMIT).default(""),
  // Defaulted, so settings stored before meal templates existed still parse.
  mealTemplates: z.object({
    hippos: z.array(mealTemplateSchema).max(MEAL_TEMPLATE_LIMIT),
    gators: z.array(mealTemplateSchema).max(MEAL_TEMPLATE_LIMIT),
  }).strict().default({ hippos: [], gators: [] }),
  // Defaulted, so settings stored before targets were dated still parse.
  targetHistory: z.object({ hippos: pastTargetsSchema, gators: pastTargetsSchema })
    .strict().default({ hippos: [], gators: [] }),
  // Centimetres and a year, zero for not given. Defaulted for older settings.
  height: z.object({ hippos: finite.max(300), gators: finite.max(300) })
    .strict().default({ hippos: 0, gators: 0 }),
  birthYear: z.object({ hippos: birthYear, gators: birthYear })
    .strict().default({ hippos: 0, gators: 0 }),
}).strict();
