"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, ChevronsDownUp, ChevronsUpDown, Clock, Copy, MessageCircle, Sparkles, Split, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CollapsibleCard } from "@/components/collapsible-card";
import { Choice, DayButtons, Field } from "@/components/form-controls";
import { athleteOutline } from "@/lib/athlete-outline";
import {
  ATHLETES,
  ESTIMATORS,
  MEAL_TEMPLATE_GRAMS_LIMIT,
  clockTime,
  isClockTime,
  type Estimator,
  type Macros,
  type Meal,
  type MealTemplateItem,
} from "@/lib/domain";
import { addDays, api, message, newId } from "@/lib/client";
import { NDJSON, readEstimate, type MissedEstimate, type PartialEstimate } from "@/lib/estimate-stream";
import {
  DEFAULT_WEIGHTS,
  blendEstimates,
  defaultIncluded,
  readWeights,
  writeWeights,
  type AnswerProvider,
  type EstimateWeights,
} from "@/lib/estimate-blend";
import { bothOf, isText, oneOf, textOf, type Draft } from "@/lib/drafts";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useCommandShortcut, useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { MealTemplateList } from "@/components/meal/meal-templates";
import { DishShares, MealDishes } from "@/components/meal/meal-dishes";
import { MealItems } from "@/components/meal/meal-items";
import { IngredientWeights } from "@/components/meal/meal-ingredients";
import { useIngredientEstimates } from "@/components/meal/ingredient-estimates";
import { MealPhotos, sendForLater, useMealPhotos } from "@/components/meal/meal-photos";
import { QUEUED_PHOTO_NAME } from "@/lib/meal-photos";
import { TemplateSuggestion } from "@/components/meal/template-suggestion";
import { RepeatNotice } from "@/components/meal/repeat-notice";
import { estimatedFrom, repeatHeldOf, repeatKeyOf, type RepeatHeld, type ReusedFrom } from "@/lib/repeat-meal";
import { EstimatorWeights, type Answer, type AnswerFigure } from "@/components/meal/estimator-weights";
import { mealKey } from "@/lib/common-meals";
import {
  captureIngredientNutrition,
  hasIngredientNutrition,
  ingredientTotals,
  leftOut,
  loggedIngredients,
  normalizeItems,
  servedItems,
  toTenths,
  withAmount,
} from "@/lib/meal-ingredients";
import {
  buildTemplate,
  itemsFromText,
  templateAdditions,
  templateDescription,
  upsertTemplate,
  type MealOffer,
  type MealTemplates,
} from "@/lib/meal-templates";
import {
  CONVERSATION_LIMIT,
  MAX_REPLIES,
  REPLY_LIMIT,
  ownPrevious,
  type MealEstimate as Estimate,
} from "@/lib/estimate-conversation";
import { macroCalories } from "@/lib/meal-calories";
import { fanOutMeal, type LoggingFor, type MealDraft } from "@/lib/meal-fanout";
import { mealForTime } from "@/lib/meal-time";
import { heldOf, holdIntake, joinHeld, scaledIntake, type IntakeHeld } from "@/lib/intake";
import {
  DISH_LIMIT,
  EATERS,
  ETHANOL_LIMIT,
  FIBER_LIMIT,
  MACRO_LIMITS as LIMITS,
  dishHint,
  dishesFromEstimate,
  dishesOf,
  emptyDish,
  holdsEthanol,
  readDishes,
  replaceDishEstimate,
  rescaleFigure,
  scaleFigures,
  scaleOf,
  shareAsWritten,
  shareText,
  splitMeal,
  takeWrittenShare,
  type DishDraft,
  type DishScale,
  type FigureTexts,
} from "@/lib/meal-dishes";
import {
  isSize,
  scaleAt,
  sizeIngredients,
  sizeItems,
  sizeTable,
  sizedAssumptions,
  startOf,
  tableSize,
  type SizeStart,
} from "@/lib/meal-size";
import { SizeSlider } from "@/components/size-slider";
import { withoutShares, writtenDishes } from "@/lib/dish-split";
import {
  resplitBlock,
  resplitIds,
  resplitNote,
  resplitOf,
  resplitRemovals,
  sharedCopy,
  type Resplit,
} from "@/lib/meal-resplit";
import {
  anchorItem,
  assumptionSources,
  blankSeeds,
  breakdown as itemBreakdown,
  emptyItem,
  expandDish,
  itemDraft,
  itemDraftsOf,
  itemTotals,
  looseItems,
  readItems,
  seedsFromIngredients,
  withItemList,
  type ItemDraft,
  type ItemSeed,
} from "@/lib/meal-items";
import { Missed, SoFar } from "./answers";
import {
  MACRO_FIELDS,
  MEALS,
  MEAL_SHORTCUTS,
  atTime,
  browserStorage,
  emptyMacros,
  figuresOf,
  includedOf,
  keptOf,
  macroDraftOf,
  partialsOf,
  savedEstimate,
  type EstimateTurn,
  type Kept,
  type MacroDraft,
} from "./form-model";

export function MealForm({
  loggingFor,
  meals,
  templates,
  today,
  grokReady,
  queueReady,
  active = true,
  shortcutsEnabled = false,
  editing,
  draftId,
  draft,
  shown = true,
  onLoggingFor,
  onCancelEdit,
  onStartNew,
  onDiscard,
  onSave,
  onSaveTemplates,
  onWorking,
  onEstimateComplete,
}: {
  loggingFor: LoggingFor;
  meals: Meal[];
  templates: MealTemplates | undefined;
  today: string;
  grokReady: boolean;
  /** The background worker can estimate. It asks the gateway, never the direct API. */
  queueReady: boolean;
  active?: boolean;
  shortcutsEnabled?: boolean;
  editing?: Meal | null;
  /** The draft this form writes, held for this tab while it is mounted. */
  draftId?: string;
  /** What was typed here before and not saved, which the form opens with. */
  draft?: Draft | null;
  /** On screen, rather than set aside while it estimates. */
  shown?: boolean;
  onLoggingFor: (next: LoggingFor) => void;
  onCancelEdit?: () => void;
  /**
   * Set this meal aside in Drafts and start a fresh one. Offered mid-estimate
   * too: the meal set aside goes on estimating, and its answer lands on it.
   */
  onStartNew?: () => void;
  /** This meal thrown away, for a fresh one: gone, not set aside. */
  onDiscard?: () => void;
  /** Meals to save, and saved meals to delete: a meal split after saving can leave one with no share. */
  onSave: (batch: Meal[], removed: string[]) => Promise<void>;
  onSaveTemplates: (next: MealTemplates, notice: string) => Promise<void>;
  /** Whether an estimate is out for this meal, said once its draft holds what came back. */
  onWorking?: (working: boolean) => void;
  /** An estimate is in, or failed, for the meal named. */
  onEstimateComplete?: (error?: string, called?: string) => void;
}) {
  // A draft's fields win over the entry being edited: they are what was typed since.
  const from = draft?.state ?? null;
  // An edit split by dish is a meal for both from then on, saved over the
  // meal being edited and the other athlete's copy of it (`lib/meal-resplit.ts`).
  const [resplit, setResplit] = useState<Resplit | null>(() => (editing ? resplitOf(from?.resplit) : null));
  // Controlled by the switch in the header, so the two never disagree.
  // An open edit stays on that record's athlete; the header keeps its own switch.
  const who: LoggingFor = editing ? (resplit ? "both" : editing.athlete) : loggingFor;
  const [day, setDay] = useState(textOf(from?.day, editing?.day ?? today));
  // A new meal starts at the clock; an older one without a time stays without.
  const [time, setTime] = useState(textOf(from?.time, editing ? editing.time ?? "" : clockTime()));
  // A new meal follows its time of day, or the clock when it has none. An
  // edit, or a tap on a usual meal, keeps the sitting that was chosen. Null
  // means "still the clock".
  const [picked, setSlot] = useState<Meal["meal"] | null>(
    from && "picked" in from ? oneOf(from.picked, MEALS) ?? null : editing?.meal ?? null,
  );
  const slot = picked ?? mealForTime(atTime(time));
  // A queued meal keeps what was typed in its assumptions; anything else saved
  // starts from its name, so it can be estimated again without retyping.
  const [ingredients, setIngredients] = useState<MealTemplateItem[]>(() =>
    Array.isArray(from?.ingredients) ? normalizeItems(from.ingredients as MealTemplateItem[]) : editing ? loggedIngredients(editing) : [],
  );
  const [description, setDescription] = useState(textOf(
    from?.description,
    editing?.source === "queued" ? editing.assumptions : templateDescription(ingredients) || editing?.name || "",
  ));
  // The words the dishes were estimated from. The box they were typed in goes
  // away once they are dishes, and this keeps them at the top, folded.
  const [prompt, setPrompt] = useState(textOf(from?.prompt, ""));
  // Photos of the meal, sent with each estimate. Not part of the draft.
  const photos = useMealPhotos();
  // A meal waiting for its background estimate, opened again: the photos it
  // was saved with are on the server, and saving it to the queue keeps them.
  const heldPhotos = editing?.source === "queued" ? editing.photoSet : undefined;
  const [name, setName] = useState(textOf(from?.name, editing?.name ?? ""));
  const [macros, setMacros] = useState<MacroDraft>(() =>
    macroDraftOf(from?.macros) ?? (editing
      ? {
          calories: String(editing.macros.calories),
          protein: String(editing.macros.protein),
          carbs: String(editing.macros.carbs),
          fat: String(editing.macros.fat),
        }
      : emptyMacros),
  );
  const [ethanol, setEthanol] = useState(textOf(
    from?.ethanol,
    editing && (editing.meal === "Alcohol" || editing.macros.alcohol) ? String(editing.macros.alcohol ?? 0) : "",
  ));
  const [fiber, setFiber] = useState(textOf(from?.fiber, editing ? String(editing.macros.fiber ?? 0) : ""));
  // The whole meal made bigger or smaller, as a dish is. Null while it is as it came.
  const [mealScale, setMealScale] = useState<DishScale | null>(() => scaleOf(from?.mealScale));
  // What the meal's size bar resizes from, so rounding never builds up.
  const sizedFrom = useRef<SizeStart | null>(null);
  const [assumptions, setAssumptions] = useState(textOf(from?.assumptions, editing?.assumptions ?? ""));
  // The estimate's sodium, sugar, caffeine, fruit and vegetables, not shown,
  // held with the calories they came with so they are saved in step with the
  // meal's (lib/intake.ts). A draft from before intake takes the edit's.
  const [intake, setIntake] = useState<IntakeHeld | null>(() =>
    from && "intake" in from
      ? heldOf(from.intake)
      : editing?.intake ? { intake: editing.intake, calories: editing.macros.calories } : null,
  );
  const [confidence, setConfidence] = useState<Estimate["confidence"] | null>(
    oneOf(from?.confidence, ["low", "medium", "high"] as const) ?? null,
  );
  const [answeredBy, setAnsweredBy] = useState<Estimator | null>(
    from && "answeredBy" in from
      ? oneOf(from.answeredBy, Object.keys(ESTIMATORS) as Estimator[]) ?? null
      : editing?.estimator ?? null,
  );
  const [source, setSource] = useState<Meal["source"]>(
    oneOf(from?.source, ["manual", "grok", "queued"] as const) ?? editing?.source ?? "manual",
  );
  const [adjusted, setAdjusted] = useState(from?.adjusted === true);
  // The words the figures were estimated from, as the server keyed them, so
  // a meal described the same way later can reuse them, and the past meal
  // they were reused from, when they were (lib/repeat-meal.ts).
  const [repeat, setRepeat] = useState<RepeatHeld | null>(() =>
    repeatHeldOf(from && "repeat" in from ? from.repeat : editing?.estimatedFrom),
  );
  const [estimating, setEstimating] = useState(false);
  // Each estimator's answer as it lands, and which of them the average uses.
  const [partials, setPartials] = useState<Answer[]>(() => partialsOf(from?.partials));
  // Each one asked that gave nothing, and why. Without it a provider could
  // fail on every meal and the form would only ever show the others.
  const [missed, setMissed] = useState<MissedEstimate[]>([]);
  const [included, setIncluded] = useState<AnswerProvider[] | null>(() => includedOf(from?.included));
  // The weights are this phone's defaults. The first paint uses the built-in
  // ones, and the stored ones replace them once the page can read them.
  const [weights, setWeights] = useState<EstimateWeights>(DEFAULT_WEIGHTS);
  const weightsRef = useRef(weights);
  weightsRef.current = weights;
  const stopper = useRef<AbortController | null>(null);
  const acceptProvisional = useRef<(() => void) | null>(null);
  // The estimator turned the description down. Rewording is what helps, so it
  // is not offered to the background estimate until it changes.
  const [rejected, setRejected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Lives with the open draft only. Saving keeps the final macros and
  // assumptions; a saved meal reopens with those as the estimate to reply to.
  const [conversation, setConversation] = useState<EstimateTurn[]>(() =>
    Array.isArray(from?.conversation)
      ? (from.conversation as EstimateTurn[])
      : editing && editing.source !== "queued" ? [{ estimate: savedEstimate(editing) }] : [],
  );
  const [reply, setReply] = useState(textOf(from?.reply, ""));
  const [replyError, setReplyError] = useState("");
  const [refineOpen, setRefineOpen] = useState(false);
  // A reply has been answered and the dialog is still up. The send button is
  // disabled once the box is cleared, which looked like the estimator was
  // still working, so this is what turns the way back into the main action.
  const [justFinished, setJustFinished] = useState(false);
  // The template this draft was filled from, so a later save updates that one
  // rather than adding a second copy. Null is a new template.
  const [kept, setKept] = useState<Kept | null>(keptOf(from?.kept));
  const [templateSaving, setTemplateSaving] = useState(false);
  // An ingredient being estimated on its own, to add to the meal.
  // A shared meal written down dish by dish. Any dishes at all make this a
  // split meal; removing the last goes back to one meal. An edit is one
  // person's record, so it splits only once Split by dish makes it a meal
  // for both.
  const [dishes, setDishes] = useState<DishDraft[]>(() => (editing && !resplit ? [] : dishesOf(from?.dishes)));
  // Which dishes are being estimated. Several can be, and a finished one
  // only takes itself off, so it cannot clear one that is still out.
  const estimatingDishes = useRef(new Set<string>());
  const [estimatingDishIds, setEstimatingDishIds] = useState<ReadonlySet<string>>(() => new Set());
  // Bumped when the form is cleared, so an answer that comes back afterwards
  // is dropped instead of written onto the next meal.
  const dishEpoch = useRef(0);
  const ingredientEstimates = useIngredientEstimates({
    ingredients,
    blocked: estimating,
    epoch: dishEpoch,
    write: writeIngredients,
  });
  const [dishErrors, setDishErrors] = useState<Record<string, string>>({});
  // A meal for both is split by dish unless you say it was the same meal for
  // each of you. Dishes already written stay split whoever it is for. An edit
  // is split only once Split by dish turns it into a meal for both.
  const [unsplit, setUnsplit] = useState(from?.unsplit === true);
  const splitting = resplit !== null || (!editing && (dishes.length > 0 || (who === "both" && !unsplit)));
  // Split, but with no dishes yet: the description waits to become them.
  const describing = splitting && dishes.length === 0;
  const eaters = who === "both" ? EATERS : ([who] as const);
  // One meal opened up into its items. While it is, the meal's figures are
  // the items added up, and its own boxes only show them.
  const [items, setItems] = useState<ItemDraft[]>(() => (from ? itemDraftsOf(from.items) : []));
  // Something about the items changed since they were opened, so saving lists
  // them in the assumptions, ahead of what the estimate said.
  const [itemsEdited, setItemsEdited] = useState(from?.itemsEdited === true);
  const expanded = !splitting && items.length > 0;
  const itemSums = expanded ? itemTotals(items) : null;
  const shownMacros: MacroDraft = itemSums
    ? { calories: itemSums.calories, protein: itemSums.protein, carbs: itemSums.carbs, fat: itemSums.fat }
    : macros;
  const shownFiber = itemSums ? itemSums.fiber : fiber;
  const shownEthanol = itemSums ? itemSums.ethanol : ethanol;
  const shownFigures: FigureTexts = { ...shownMacros, fiber: shownFiber, ethanol: shownEthanol };
  // The meal is its weighed ingredients, each with its own slider.
  const weighing = !splitting && !expanded && hasIngredientNutrition(ingredients);
  const mealPercent = mealScale?.percent ?? 100;
  // What the meal was at 100%. Opened up, it is the items, resized with it.
  const mealFull = !mealScale
    ? null
    : expanded ? ((Number(shownMacros.calories) || 0) * 100) / mealPercent : mealScale.base.calories;
  // Ethanol counts on any sitting. Its box shows on an Alcohol sitting, and on
  // any other once the meal, an item or a dish holds some, as a dinner with
  // wine does. Each item is read as typed, since their sum counts a mistyped
  // one as 0 that saving still refuses. Once shown it stays for this meal, so
  // clearing the box to retype it does not take the box away.
  const ethanolHeld = holdsEthanol(shownEthanol) ||
    items.some((item) => holdsEthanol(item.ethanol)) ||
    dishes.some((dish) => holdsEthanol(dish.ethanol));
  const [ethanolSeen, setEthanolSeen] = useState(ethanolHeld);
  if (ethanolHeld && !ethanolSeen) setEthanolSeen(true);
  const showEthanol = slot === "Alcohol" || ethanolHeld || ethanolSeen;
  const conversationLog = useRef<HTMLDivElement>(null);
  const replyButton = useRef<HTMLButtonElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  // The request outlives the render that started it. Read this, not the
  // closed-over flag, so a reply they already left does not reopen as finished.
  const refineOpenRef = useRef(refineOpen);
  refineOpenRef.current = refineOpen;
  const replies = conversation.flatMap((turn) => (turn.reply ? [turn.reply] : []));
  const conversationFull = replies.length >= MAX_REPLIES ||
    replies.join("").length + reply.trim().length > CONVERSATION_LIMIT;
  const canReply = grokReady && !estimating && !saving && !conversationFull &&
    reply.trim().length > 0 && reply.trim().length <= REPLY_LIMIT;

  useEffect(() => {
    if (refineOpen && conversationLog.current)
      conversationLog.current.scrollTop = conversationLog.current.scrollHeight;
  }, [refineOpen, conversation.length, partials.length]);

  useEffect(() => {
    if (justFinished) doneButton.current?.focus();
  }, [justFinished]);

  useEffect(() => {
    setWeights(readWeights(browserStorage()));
  }, []);

  // A form that goes away for good, discarded, cancelled or saved, takes its
  // estimate with it: nothing would show the answer, so the estimators are
  // stopped. One set aside for a new meal or another draft is not gone: it
  // stays mounted while it estimates.
  useEffect(() => () => stopper.current?.abort(), []);

  // Stable across attempts. The endpoint upserts on id, so a retry after a
  // half-failed save corrects the athlete that landed rather than adding a
  // second copy. New ids only once the whole submit is through.
  const [draftIds, setDraftIds] = useState(() => bothOf(from?.draftIds, isText) ?? {
    hippos: newId(),
    gators: newId(),
  });

  // Everything typed, kept on this phone as it changes. Busy and error states
  // are the moment's, not the meal's, so they stay out.
  const { dirty, finish } = useFormDraft({
    kind: "meal",
    draftId,
    draft,
    editing: editing ?? null,
    who,
    shown,
    snapshot: JSON.stringify({
      day, time, picked, description, prompt, name, macros, ethanol, fiber, assumptions, intake,
      confidence, answeredBy, source, adjusted, repeat, conversation, reply, kept, draftIds,
      dishes, unsplit, resplit, partials, included, ingredients, items, itemsEdited, mealScale,
    }),
    summary: (
      name.trim() ||
      dishes.map((dish) => dish.name.trim()).filter(Boolean).join(", ") ||
      description.trim()
    ).slice(0, 80) || "Untitled meal",
    detail: picked ?? mealForTime(atTime(time)),
  });

  // Declared after the draft is kept, so it runs after it: by the time a meal
  // set aside says it is done, its draft holds the answer, and the form can go.
  const working = estimating || estimatingDishIds.size > 0;
  const reportWorking = useEffectEvent((value: boolean) => onWorking?.(value));
  useEffect(() => reportWorking(working), [working]);

  /** What the meal is called in a notice: the estimate's name once there is one. */
  const called = (named = "") =>
    (named.trim() || name.trim() || description.trim() || prompt.trim()).slice(0, 80) || "Untitled meal";

  const parsedMacros = MACRO_FIELDS.reduce((out, { key }) => {
    out[key] = Number(shownMacros[key].trim());
    return out;
  }, {} as Macros);
  const ethanolRaw = shownEthanol.trim();
  const ethanolGrams = ethanolRaw === "" ? 0 : Number(ethanolRaw);
  const ethanolOk = Number.isFinite(ethanolGrams) && ethanolGrams >= 0 && ethanolGrams <= ETHANOL_LIMIT;
  const fiberRaw = shownFiber.trim();
  const fiberGrams = fiberRaw === "" ? 0 : Number(fiberRaw);
  const fiberOk = Number.isFinite(fiberGrams) && fiberGrams >= 0 && fiberGrams <= FIBER_LIMIT
    && Number.isFinite(parsedMacros.carbs) && fiberGrams <= parsedMacros.carbs;
  const counted = { ...parsedMacros, alcohol: ethanolGrams, fiber: fiberGrams };
  const canCheckCalories = ethanolOk && fiberOk &&
    MACRO_FIELDS.some(({ key }) => shownMacros[key].trim() !== "" || ethanolRaw !== "" || fiberRaw !== "") &&
    MACRO_FIELDS.every(({ key }) => Number.isFinite(parsedMacros[key]) &&
      parsedMacros[key] >= 0 && parsedMacros[key] <= LIMITS[key]);
  const breakdown = macroCalories(counted);
  const formatCalories = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });

  function reset() {
    dishEpoch.current += 1;
    estimatingDishes.current = new Set();
    setEstimatingDishIds(new Set());
    setDescription("");
    setPrompt("");
    photos.clear();
    setIngredients([]);
    ingredientEstimates.setError("");
    setName("");
    setMacros(emptyMacros);
    setEthanol("");
    setEthanolSeen(false);
    setFiber("");
    setMealScale(null);
    setAssumptions("");
    setIntake(null);
    setConfidence(null);
    setAnsweredBy(null);
    setPartials([]);
    setMissed([]);
    setIncluded(null);
    setSource("manual");
    setAdjusted(false);
    setRepeat(null);
    setConversation([]);
    setReply("");
    setReplyError("");
    setRefineOpen(false);
    setRejected(false);
    setKept(null);
    setDishes([]);
    setDishErrors({});
    setUnsplit(false);
    setItems([]);
    setItemsEdited(false);
  }

  /**
   * Turns the meal into dishes without estimating it. Figures already on the
   * form came from the whole meal, so they stay together as the first dish,
   * estimate and all. A description with no figures yet is cut into dishes
   * where it was written as dishes, each to be typed in or estimated. Every
   * dish starts shared half and half, unless a share was written with it,
   * such as "fries (80% h)". A name typed for the whole meal stays the meal's
   * name, unless it was all there was, in which case it is what gets cut into
   * dishes instead.
   */
  function splitByDish() {
    const text = description.trim() || name.trim();
    const written = writtenDishes(text, DISH_LIMIT);
    const figured = assumptions.trim() !== "" || shownFiber.trim() !== "" || shownEthanol.trim() !== "" ||
      MACRO_FIELDS.some(({ key }) => shownMacros[key].trim() !== "");
    const made: DishDraft[] = figured
      ? shareAsWritten([{
          ...emptyDish(newId()),
          // Whole: the description is what the figures came from, and what
          // the dish's own estimate will read, less any share written in it.
          name: withoutShares(text).trim() || text,
          ...shownMacros,
          fiber: shownFiber,
          ethanol: shownEthanol,
          source: source === "grok" ? "grok" : "manual",
          estimator: answeredBy,
          confidence,
          adjusted,
          assumptions: listedAssumptions(),
          intake,
          // A resized meal is a resized dish, still saying what 100% was.
          scale: mealScale && expanded ? scaleAt(shownFigures, mealScale.percent) : mealScale,
        }], written)
      : written.map((dish) => ({
          ...emptyDish(newId()),
          name: dish.name,
          ...(dish.share ? { share: shareText(dish.share) } : {}),
          ...(dish.quantity ? { quantity: dish.quantity } : {}),
        }));
    const typedPrompt = description.trim();
    const mealName = typedPrompt ? name : "";
    reset();
    if (typedPrompt) setPrompt(typedPrompt);
    setName(mealName);
    setError("");
    setDishes(made.length ? made : [emptyDish(newId())]);
  }

  /**
   * A saved meal split by dish: from here on a meal for both, cut as a new
   * meal would be. The other athlete's copy is looked for now, among the
   * meals as saved, so the edits since do not stop it matching.
   */
  function splitSaved() {
    if (!editing) return;
    setResplit({ copyId: sharedCopy(editing, meals)?.id ?? null });
    splitByDish();
  }

  function changeDish(id: string, change: (dish: DishDraft) => DishDraft) {
    setDishes((current) => current.map((dish) => (dish.id === id ? change(dish) : dish)));
    setError("");
  }

  function removeDish(id: string) {
    if (estimatingDishes.current.has(id)) return;
    const next = dishes.filter((dish) => dish.id !== id);
    setDishes(next);
    // Back to one box: the words the dishes came from are what it opens with.
    if (!next.length && prompt && !description.trim()) setDescription(prompt);
    setDishErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setError("");
  }

  /**
   * A dish opened up into its items, each a dish of its own that keeps the
   * dish's share, as long as they all fit beside the rest.
   */
  function expandDishItems(id: string) {
    if (estimatingDishes.current.has(id)) return;
    setDishes((current) => {
      const at = current.findIndex((dish) => dish.id === id);
      if (at < 0) return current;
      const made = expandDish(current[at], newId);
      if (made.length < 2 || current.length - 1 + made.length > DISH_LIMIT) return current;
      return [...current.slice(0, at), ...made, ...current.slice(at + 1)];
    });
    setDishErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setError("");
  }

  /**
   * One dish's own estimate. The dish's text is the description, as typed,
   * less a share written in it, which goes into the share boxes instead.
   * Another dish can be estimated at the same time. The answer is written
   * onto this dish by its id, so the two cannot land on each other, and a
   * second click on this one while it is out does not start a second ask.
   */
  async function estimateDish(id: string) {
    if (saving || estimatingDishes.current.has(id)) return;
    const typed = dishes.find((dish) => dish.id === id);
    const taken = typed ? takeWrittenShare(typed) : null;
    const text = taken?.name.trim() ?? "";
    if (text.length < 3) return;
    if (taken !== typed) changeDish(id, takeWrittenShare);
    estimatingDishes.current.add(id);
    setEstimatingDishIds(new Set(estimatingDishes.current));
    const epoch = dishEpoch.current;
    setError("");
    setDishErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    try {
      const { estimate, provider } = await api<{ estimate: Estimate; provider?: Estimator }>("/api/estimate", {
        method: "POST",
        body: JSON.stringify({ description: text, dishes: dishHint(text) }),
      });
      if (dishEpoch.current !== epoch) return;
      // One dish keeps its words, its count and its share. One that comes
      // back as several takes its place, each with its share, unless they
      // would not fit beside the rest, when it stays one dish. Read from the
      // dishes as they are now, not as they were when this was asked, so an
      // answer that lands second still finds its own dish.
      setDishes((current) => (
        dishEpoch.current === epoch ? replaceDishEstimate(current, id, estimate, provider, newId) : current
      ));
      if (dishEpoch.current !== epoch) return;
      // A dish with ethanol makes it an Alcohol sitting, as it does for a
      // whole meal. Picking another sitting afterwards keeps the ethanol.
      if ((estimate.alcohol ?? 0) > 0) setSlot("Alcohol");
      onEstimateComplete?.(undefined, called(estimate.name || text));
    } catch (problem) {
      if (dishEpoch.current !== epoch) return;
      onEstimateComplete?.(message(problem), called(text));
      setDishErrors((current) => ({ ...current, [id]: message(problem) }));
    } finally {
      if (dishEpoch.current !== epoch) return;
      estimatingDishes.current.delete(id);
      setEstimatingDishIds(new Set(estimatingDishes.current));
    }
  }

  function markManual(clearIngredients = true) {
    if (clearIngredients) setIngredients([]);
    setError("");
    if (source === "grok") {
      setSource("manual");
      setAdjusted(true);
    }
  }

  /**
   * The figures an estimate, or a change of which answers count, writes in.
   * With the meal opened up into its items, the items follow: they are made
   * again from the new answer, so they still add up to it, and they close
   * when it does not list two or more.
   */
  function writeFields(
    estimate: Estimate,
    provider: Estimator | null,
    answers: readonly PartialEstimate[] = [],
    answerWeights: EstimateWeights = weightsRef.current,
    keepItems = false,
  ) {
    if (keepItems) {
      const sources = answers.length > 1
        ? answers.map((answer) => ({ assumptions: answer.estimate.assumptions, weight: answerWeights[answer.provider] }))
        : assumptionSources(estimate.assumptions);
      const seeds = itemBreakdown(sources, {
        calories: estimate.calories,
        protein: estimate.protein,
        carbs: estimate.carbs,
        fat: estimate.fat,
        fiber: estimate.fiber ?? 0,
        alcohol: estimate.alcohol ?? 0,
      }, description);
      setItems(seeds.map((seed) => itemDraft(newId(), seed)));
      setItemsEdited(false);
    }
    const items = itemsFromText(description, estimate.name);
    // The estimate only saw what is in the meal. Options slid to zero keep
    // their own figures and stay offered, so updating the template keeps them.
    const options = ingredients.filter(leftOut);
    setIngredients([...captureIngredientNutrition(
      items,
      estimate,
      estimate.assumptions,
      answers.length > 1 ? answers.map((answer) => ({
        assumptions: answer.estimate.assumptions,
        weight: answerWeights[answer.provider],
      })) : undefined,
    ), ...options]);
    setName(estimate.name.slice(0, 300));
    setEthanol(String(estimate.alcohol ?? 0));
    setFiber(String(estimate.fiber ?? 0));
    if ((estimate.alcohol ?? 0) > 0) setSlot("Alcohol");
    setMacros({
      calories: String(estimate.calories),
      protein: String(estimate.protein),
      carbs: String(estimate.carbs),
      fat: String(estimate.fat),
    });
    setAssumptions(estimate.assumptions);
    setIntake(holdIntake(estimate));
    setConfidence(estimate.confidence);
    setAnsweredBy(provider && provider in ESTIMATORS ? provider : null);
    setSource("grok");
    setAdjusted(false);
    // The estimate's figures are the meal at 100%, as they are for a dish.
    setMealScale(null);
  }

  const chosen = included ?? defaultIncluded(partials).map((answer) => answer.provider);

  /**
   * The meal becomes the weighted average of whichever answers are switched
   * on. An answer whose figures you typed over makes the meal your own
   * numbers, as editing the meal's own figures does.
   */
  function applyBlend(
    providers: readonly AnswerProvider[],
    nextWeights: EstimateWeights,
    answers: readonly Answer[] = partials,
  ) {
    const picked = answers.filter((partial) => providers.includes(partial.provider));
    const blended = blendEstimates(picked, nextWeights);
    if (!blended) return;
    writeFields(blended.estimate, blended.provider, picked, nextWeights, expanded);
    if (picked.some((answer) => answer.edited)) {
      setSource("manual");
      setAdjusted(true);
    }
    setConversation((current) => current.length
      ? [...current.slice(0, -1), { ...current[current.length - 1], estimate: blended.estimate }]
      : [{ estimate: blended.estimate }]);
  }

  /** One estimator's figure typed over. The meal is averaged again from it, if it counts. */
  function changeAnswerFigure(provider: AnswerProvider, figure: AnswerFigure, value: number) {
    const next = partials.map((answer) => answer.provider === provider
      ? { ...answer, edited: true, estimate: { ...answer.estimate, [figure]: value } }
      : answer);
    setPartials(next);
    if (chosen.includes(provider)) applyBlend(chosen, weightsRef.current, next);
  }

  function toggleProvider(provider: AnswerProvider) {
    const on = chosen.includes(provider);
    if (on && chosen.length === 1) return;
    const next = on ? chosen.filter((name) => name !== provider) : [...chosen, provider];
    setIncluded(next);
    applyBlend(next, weightsRef.current);
  }

  function changeWeight(provider: AnswerProvider, weight: number) {
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) return;
    const next = { ...weightsRef.current, [provider]: Math.round(weight) };
    setWeights(next);
    weightsRef.current = next;
    writeWeights(browserStorage(), next);
    // One answer is itself, so a weight only moves the figures when two or
    // more are included. The number is still the default for the next meal.
    if (chosen.filter((name) => partials.some((partial) => partial.provider === name)).length > 1)
      applyBlend(chosen, next);
  }

  /**
   * A fresh estimate, or with a follow-up, the next turn of the conversation.
   * fresh asks the estimators even when a past meal was described the same way.
   */
  async function estimate(followUp?: string, fresh = false) {
    if (estimating || saving) return;
    const refining = followUp !== undefined;
    const previous = conversation.at(-1)?.estimate;
    if (refining && (!previous || !canReply)) return;
    // Each estimator's own last answer, taken before this turn clears them.
    const byEstimator = refining && previous
      ? ownPrevious(previous, { figures: canCheckCalories ? counted : undefined, assumptions }, partials)
      : undefined;
    // A meal for both, not split yet, is estimated dish by dish. A share
    // written with a dish is not food, so the estimate never reads it.
    const asDishes = describing && !refining;
    const described = asDishes ? withoutShares(description).trim() : description.trim();
    // With photos the dishes are what they show, and the words are notes on
    // them: "large portions, cooked in olive oil" cut at its comma was sent as
    // two dishes for the estimate to keep. Without photos, a meal with too few
    // words goes by its name.
    const images = photos.sent;
    const hint = asDishes && !images.length ? dishHint(description) : [];
    const named = `Meal: ${name.trim()}`;
    const words = described.length >= 3 ? described
      : images.length ? described || (name.trim() ? named : "")
      : named;
    setError("");
    setReplyError("");
    setRejected(false);
    setJustFinished(false);
    setPartials([]);
    setMissed([]);
    setIncluded(null);
    // A fresh estimate is a new answer for the whole meal, so its items close
    // once it lands; until then they hold the meal, which a failed or stopped
    // estimate leaves as it was. A reply keeps them open, following the answer.
    const keepItems = refining && expanded;
    const closeItems = () => {
      if (refining) return;
      setItems([]);
      setItemsEdited(false);
    };
    const stop = new AbortController();
    stopper.current = stop;
    let accepted = false;
    acceptProvisional.current = null;
    setEstimating(true);
    try {
      const response = await fetch("/api/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: `${NDJSON}, application/json` },
        signal: stop.signal,
        body: JSON.stringify({
          description: words,
          ...(hint.length || (asDishes && images.length) ? { dishes: hint } : {}),
          ...(images.length ? { images } : {}),
          ...(fresh && !refining ? { fresh: true } : {}),
          // The figures on the form, not the last answer, when they have been
          // edited and still make sense, so a reply starts from what you see.
          ...(refining && previous ? {
            refinement: {
              previous: {
                ...previous,
                ...(canCheckCalories ? counted : {}),
                name: name.trim() || previous.name,
                assumptions: listedAssumptions(),
              },
              replies: [...replies, followUp],
              ...(byEstimator ? { byEstimator } : {}),
            },
          } : {}),
        }),
      });
      // Only a whole meal from words alone has a key: never a reply, a meal
      // asked for dish by dish, or one with photos.
      const key = refining || asDishes ? null : repeatKeyOf(response.headers);
      const applyResult = (
        estimate: Estimate,
        provider: Estimator | undefined,
        landed: PartialEstimate[],
        reused?: ReusedFrom,
      ) => {
        if (asDishes) {
          setRepeat(null);
          // The meal's name stays as typed: left blank, each of you is named
          // after your own dishes. The per-model box is for a whole meal.
          setPartials([]);
          setIncluded(null);
          closeItems();
          setDishes(shareAsWritten(
            dishesFromEstimate(estimate, provider, newId, undefined, described),
            writtenDishes(description, DISH_LIMIT),
          ));
          if (description.trim()) setPrompt(description.trim());
          setDescription("");
          setDishErrors({});
          if ((estimate.alcohol ?? 0) > 0) setSlot("Alcohol");
          onEstimateComplete?.(undefined, called(described || estimate.name));
          return;
        }
        // Two or more answers are blended here, each by its confidence, and a
        // weight saved on this phone counts. One answer, or a reply that did
        // not stream, is the estimator's own settled meal.
        const choice = landed.length > 1 ? defaultIncluded(landed) : landed;
        const blended = landed.length > 1 ? blendEstimates(choice, weightsRef.current) : null;
        const used = blended?.estimate ?? estimate;
        const usedBy = blended?.provider ?? (provider && provider in ESTIMATORS ? provider : null);
        setIncluded(choice.length ? choice.map((answer) => answer.provider) : null);
        closeItems();
        writeFields(used, usedBy, choice, weightsRef.current, keepItems);
        // A reply changes the figures for these words, so they are not
        // reused, and are no longer the past meal's.
        setRepeat((current) => refining
          ? current && { key: current.key, confidence: current.confidence, replied: true }
          : key ? { key, confidence: used.confidence, ...(reused ? { from: reused } : {}) } : null);
        setConversation((current) => refining
          ? [...current, { reply: followUp, estimate: used }]
          : [{ estimate: used }]);
        setReply("");
        if (refining && refineOpenRef.current) setJustFinished(true);
        onEstimateComplete?.(undefined, called(used.name));
      };
      const landed: PartialEstimate[] = [];
      const { estimate, provider, reused } = await readEstimate(response, (partial) => {
        if (stop.signal.aborted || accepted) return;
        const next = [...landed.filter((held) => held.provider !== partial.provider), partial];
        landed.splice(0, landed.length, ...next);
        setPartials(next);
        acceptProvisional.current = () => {
          if (stop.signal.aborted) return;
          accepted = true;
          const latest = next[next.length - 1];
          applyResult(latest.estimate, latest.provider, next);
          acceptProvisional.current = null;
          stop.abort();
        };
      }, (gave) => setMissed((current) => [...current.filter((held) => held.provider !== gave.provider), gave]));
      if (!stop.signal.aborted) applyResult(estimate, provider, landed, reused);
    } catch (problem) {
      // Stopped on purpose: the form is as it was, ready to edit.
      if (stop.signal.aborted) return;
      setPartials([]);
      setMissed([]);
      setIncluded(null);
      onEstimateComplete?.(message(problem), called(described));
      if (refining) {
        setReplyError(`${message(problem)} Your current estimate and reply have been kept.`);
        return;
      }
      setError(message(problem));
      // Only 400 means rewording would help. Anything else, unreachable, every
      // CLI failing, the daily cap, can still go to the background estimate,
      // which spends no quota, so a capped meal still gets filled.
      setRejected((problem as Error & { status?: number }).status === 400);
    } finally {
      if (stopper.current === stop) {
        stopper.current = null;
        acceptProvisional.current = null;
      }
      setEstimating(false);
      // A finished estimate keeps each model's description on the form. Stop
      // throws them away with the attempt.
      if (stop.signal.aborted && !accepted) {
        setPartials([]);
        setMissed([]);
        setIncluded(null);
      }
    }
  }

  function applyOffer(athlete: "hippos" | "gators", offer: MealOffer) {
    if (loggingFor !== athlete) onLoggingFor(athlete);
    setDescription(templateDescription(offer.items) || offer.name);
    setIngredients(offer.items);
    ingredientEstimates.setError("");
    setConversation([{ estimate: savedEstimate(offer) }]);
    setReply("");
    setReplyError("");
    setRejected(false);
    setName(offer.name);
    setSlot(offer.meal);
    setMacros({
      calories: String(offer.macros.calories),
      protein: String(offer.macros.protein),
      carbs: String(offer.macros.carbs),
      fat: String(offer.macros.fat),
    });
    setEthanol(offer.macros.alcohol ? String(offer.macros.alcohol) : "");
    setFiber(offer.macros.fiber ? String(offer.macros.fiber) : "");
    setMealScale(null);
    setAssumptions(offer.assumptions);
    setIntake(offer.intake ? { intake: offer.intake, calories: offer.macros.calories } : null);
    setSource("manual");
    setAdjusted(false);
    setRepeat(null);
    setConfidence(null);
    setAnsweredBy(null);
    setPartials([]);
    setMissed([]);
    setIncluded(null);
    setItems([]);
    setItemsEdited(false);
    setError("");
    setKept(offer.saved ? { id: offer.id, athlete, sourceKey: offer.sourceKey } : null);
  }

  /**
   * What opening the meal up would give: its saved items, else the items its
   * estimate's working lists, shared out to add up to the figures on the
   * form. Each estimator counts as it does in the meal while the figures are
   * still the blend. A meal with no figures yet opens into blank items where
   * it was written as several, to type in. Fewer than two is nothing to open.
   */
  function itemSeeds(): ItemSeed[] {
    if (splitting || expanded) return [];
    const figured = MACRO_FIELDS.some(({ key }) => macros[key].trim() !== "") ||
      fiber.trim() !== "" || ethanol.trim() !== "";
    if (!figured) return blankSeeds(description.trim());
    if (!canCheckCalories) return [];
    const saved = seedsFromIngredients(servedItems(ingredients), counted);
    if (saved.length) return saved;
    const counting = partials.filter((partial) => chosen.includes(partial.provider));
    const sources = source === "grok" && !adjusted && counting.length > 1
      ? counting.map((answer) => ({ assumptions: answer.estimate.assumptions, weight: weights[answer.provider] }))
      : assumptionSources(assumptions);
    return itemBreakdown(sources, counted, description);
  }

  /** The assumptions with the items listed first, once they were changed. */
  function listedAssumptions() {
    return expanded && itemsEdited ? withItemList(assumptions, looseItems(items)) : assumptions;
  }

  function expandItems(seeds: readonly ItemSeed[]) {
    if (seeds.length < 2) return;
    setItems(seeds.map((seed) => itemDraft(newId(), seed)));
    setItemsEdited(false);
    setError("");
  }

  /**
   * Back to one meal. Its figures stay what the items came to, and items that
   * were changed are listed in the assumptions, so nothing said is lost. That
   * list is then what they are, so saved ingredients from before, which a
   * new name alone would not have cleared, go.
   */
  function collapseItems() {
    setMacros(shownMacros);
    setFiber(shownFiber);
    setEthanol(shownEthanol);
    setMealScale((current) => current && scaleAt(shownFigures, current.percent));
    setAssumptions(listedAssumptions());
    if (itemsEdited) setIngredients([]);
    setItems([]);
    setItemsEdited(false);
    setError("");
  }

  /** An item changed, so the meal's figures are now your own. */
  function changeItems(change: (current: ItemDraft[]) => ItemDraft[]) {
    setItems(change);
    setItemsEdited(true);
    markManual();
  }

  /** Grams for a weighed item, how many for a counted one. Zero leaves it out. */
  function changeIngredient(index: number, amount: number) {
    if (!Number.isFinite(amount) || amount < 0 || amount > MEAL_TEMPLATE_GRAMS_LIMIT) return;
    writeIngredients(ingredients.map((item, i) => (i === index ? withAmount(item, amount) : item)));
  }

  /** Off the meal, and off the template once that is updated. */
  function removeIngredient(index: number) {
    writeIngredients(ingredients.filter((_, i) => i !== index));
  }

  /**
   * The meal's figures, description and working, from its saved ingredients.
   * A food estimated to add to them brings its own intake, joined to the
   * meal's rather than the meal's being stretched to its calories.
   */
  function writeIngredients(next: MealTemplateItem[], added?: Estimate) {
    const summed = ingredientTotals(next);
    if (!summed) return;
    if (added) {
      const before = ingredientTotals(ingredients)?.calories ?? 0;
      setIntake((current) => joinHeld([
        { held: current, calories: before },
        { held: holdIntake(added), calories: added.calories },
      ]));
    }
    const totals = toTenths(summed);
    const nextDescription = templateDescription(next);
    const nextAssumptions = assumptions.startsWith("Portions adjusted using saved ingredient nutrition.")
      ? assumptions
      : `Portions adjusted using saved ingredient nutrition.\n\n${assumptions}`.trim();
    markManual(false);
    setIngredients(next);
    setDescription(nextDescription);
    setMacros({
      calories: String(totals.calories),
      protein: String(totals.protein),
      carbs: String(totals.carbs),
      fat: String(totals.fat),
    });
    setFiber(String(totals.fiber ?? 0));
    setEthanol(String(totals.alcohol ?? 0));
    // At a size, these are the meal at that size.
    setMealScale((current) => current && scaleAt({
      calories: String(totals.calories),
      protein: String(totals.protein),
      carbs: String(totals.carbs),
      fat: String(totals.fat),
      fiber: String(totals.fiber ?? 0),
      ethanol: String(totals.alcohol ?? 0),
    }, current.percent));
    setAssumptions(nextAssumptions);
    setPartials([]);
    setMissed([]);
    setIncluded(null);
    setConversation([{ estimate: savedEstimate({ name, macros: totals, assumptions: nextAssumptions }) }]);
  }

  /** Keep the meal on the form, portions and all, without logging it. */
  async function saveAsTemplate() {
    if (estimating || saving || templateSaving) return;
    const read = expanded ? readItems(items) : null;
    const problem = (read && !read.ok ? read.error : "") || validate();
    setError(problem);
    if (problem) return;
    const listed = read?.ok ? read.items : null;
    const athletes = who === "both" ? (["hippos", "gators"] as const) : ([who] as const);
    const reuse = athletes.length === 1 && kept?.athlete === athletes[0] ? kept : null;
    let next: MealTemplates = {
      hippos: templates?.hippos ?? [],
      gators: templates?.gators ?? [],
    };
    let keptId: string | null = null;
    for (const athlete of athletes) {
      const built = buildTemplate({
        id: reuse && athlete === reuse.athlete ? reuse.id : newId(),
        name,
        meal: slot,
        items: listed ?? (ingredients.length ? ingredients : itemsFromText(description.trim() || name.trim(), name.trim())),
        macros: counted,
        assumptions: sizedAssumptions(
          listed && itemsEdited ? withItemList(assumptions, listed) : assumptions,
          mealPercent,
          mealFull ?? 0,
        ),
        sourceKey: reuse && athlete === reuse.athlete && reuse.sourceKey
          ? reuse.sourceKey
          : mealKey(name),
        intake: scaledIntake(intake, counted.calories),
      });
      if (!built.ok) {
        setError(built.error);
        return;
      }
      const written = upsertTemplate(next[athlete], built.template);
      if (!written.ok) {
        setError(written.error);
        return;
      }
      next = { ...next, [athlete]: written.templates };
      if (athletes.length === 1) keptId = written.id;
    }
    setTemplateSaving(true);
    try {
      await onSaveTemplates(
        next,
        athletes.length > 1 ? "Templates saved" : reuse ? "Template updated" : "Template saved",
      );
      if (keptId && athletes.length === 1) {
        const saved = next[athletes[0]].find((item) => item.id === keptId);
        setKept(saved ? { id: saved.id, athlete: athletes[0], sourceKey: saved.sourceKey } : null);
      }
    } catch (problem) {
      setError(message(problem));
    } finally {
      setTemplateSaving(false);
    }
  }

  function setMacro(key: keyof Macros, value: string) {
    setMacros((current) => ({ ...current, [key]: value }));
    setMealScale((current) => rescaleFigure(current, key, value));
    markManual();
  }

  /**
   * The whole meal at a size. Weighed ingredients or opened-up items are
   * what it is made of, so they are resized and its figures follow from
   * them; otherwise its own figures are, from what they are at 100%.
   */
  function resizeMeal(percent: number) {
    if (!isSize(percent) || percent === mealPercent) return;
    if (expanded || weighing) {
      setMealScale({ percent, base: scaleAt(shownFigures, mealPercent).base });
      if (expanded) {
        const start = startOf(sizedFrom.current, items, mealPercent);
        const next = sizeItems(start.parts, percent / start.percent);
        sizedFrom.current = { ...start, made: next };
        changeItems(() => next);
      } else {
        const start = startOf(sizedFrom.current, ingredients, mealPercent);
        const next = sizeIngredients(start.parts, percent / start.percent);
        sizedFrom.current = { ...start, made: next };
        writeIngredients(next);
      }
      return;
    }
    const { figures, scale } = scaleFigures({ ...macros, fiber, ethanol }, mealScale, percent);
    setMacros({ calories: figures.calories, protein: figures.protein, carbs: figures.carbs, fat: figures.fat });
    setFiber(figures.fiber);
    setEthanol(figures.ethanol);
    setMealScale(scale);
    markManual();
  }

  /** Every dish at once, from where the bar first moved them. */
  function resizeTable(percent: number) {
    const start = startOf(sizedFrom.current, dishes, table.percent);
    const next = sizeTable(start.parts, percent);
    sizedFrom.current = { ...start, made: next };
    setDishes(next);
    setError("");
  }

  /** One record, or one per athlete when logging for both. An edit stays singular. */
  function recordsFor(draft: MealDraft) {
    return fanOutMeal({
      loggingFor,
      editing: editing ? { id: editing.id, athlete: editing.athlete } : null,
      draft,
      ids: draftIds,
    });
  }

  async function saveRecords(batch: Meal[], removed: string[] = []) {
    await onSave(batch, removed);
    // Saved: the draft has done its job.
    finish(true);
    setDraftIds({ hippos: newId(), gators: newId() });
  }

  async function saveDraft(meal: MealDraft) {
    await saveRecords(recordsFor(meal));
  }

  /**
   * Save now with the description kept, and let the worker fill the macros:
   * the same estimators and the same settling, with nobody waiting on it.
   * Pressed mid-estimate, it takes over from the one on screen. Photos go to
   * the server first and the meal points to them; both are kept on the phone
   * before either is sent, so swiping away mid-upload leaves them to send
   * when the app comes back. A phone that will not keep photos sends them at
   * once, and without a connection saves nothing.
   * A queued meal opened again keeps the photos it was saved with, unless
   * photos are added in their place.
   */
  async function queueForLater() {
    const text = description.trim();
    const images = photos.sent;
    if (text.length < 3 && !images.length && !heldPhotos) {
      setError("Describe the meal or add a photo first, so it can be estimated in the background.");
      return;
    }
    // A try after one that failed does not show that failure while it runs.
    setError("");
    setSaving(true);
    try {
      let photoSet = images.length ? undefined : heldPhotos;
      if (images.length) {
        // The records the photos are for, by the ids they will be saved under.
        const meals = recordsFor({ ...queuedDraft(text), name: name.trim() || QUEUED_PHOTO_NAME })
          .map((record) => record.id);
        try {
          photoSet = await sendForLater(images, meals);
        } catch (failure) {
          setError((failure as { status?: number }).status
            ? `The photos were not saved: ${message(failure)}`
            : "The photos could not be sent, so nothing was saved. Try again with a connection, or estimate now.");
          return;
        }
      }
      // Only once the photos are kept or sent, so an estimate running is not lost to a failed send.
      stopper.current?.abort();
      await saveDraft({
        ...queuedDraft(text),
        // The words beside photos are notes on them, not the meal's name.
        name: name.trim() || (photoSet ? QUEUED_PHOTO_NAME : text.slice(0, 60)),
        ...(photoSet ? { photoSet } : {}),
      });
      reset();
    } finally {
      setSaving(false);
    }
  }

  /** A meal for the background worker to fill, with the words kept for it. */
  function queuedDraft(text: string): MealDraft {
    return {
      kind: "meal",
      day,
      ...(time && isClockTime(time) ? { time } : {}),
      name: text.slice(0, 60),
      meal: slot,
      macros: { calories: 0, protein: 0, carbs: 0, fat: 0, alcohol: 0, fiber: 0 },
      source: "queued",
      assumptions: text.slice(0, 3000),
    };
  }

  /** The day and time, which a meal and a split meal share. */
  function validateWhen() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "Pick a valid date.";
    if (time !== "" && !isClockTime(time)) return "Write the time of day as HH:MM, or leave it empty.";
    return "";
  }

  function validate() {
    if (!name.trim()) return "Name the meal, or run an estimate first.";
    const when = validateWhen();
    if (when) return when;
    if (!ethanolOk)
      return ethanolGrams > ETHANOL_LIMIT
        ? "Ethanol looks too high."
        : "Ethanol needs a number of zero or more.";
    for (const { key, label } of MACRO_FIELDS) {
      const raw = shownMacros[key].trim();
      const value = raw === "" ? 0 : Number(raw);
      if (!Number.isFinite(value) || value < 0)
        return `${label} needs a number of zero or more.`;
      if (value > LIMITS[key]) return `${label} looks too high.`;
    }
    if (!fiberOk) {
      if (!Number.isFinite(fiberGrams) || fiberGrams < 0)
        return "Fiber needs a number of zero or more.";
      if (fiberGrams > FIBER_LIMIT) return "Fiber looks too high.";
      return "Fiber is part of total carbs, so it cannot be higher.";
    }
    if (MACRO_FIELDS.every(({ key }) => parsedMacros[key] === 0) && ethanolGrams === 0)
      return "Add at least one macro value.";
    return "";
  }

  /** One meal for each of you with a share, each holding that share of every dish. */
  async function submitSplit() {
    if (!dishes.length) {
      setError(description.trim() ? "Estimate the meal, or split it by dish, first." : "Describe the meal first.");
      return;
    }
    // A share written into a dish's name and saved before leaving the box.
    const taken = dishes.map(takeWrittenShare);
    if (taken.some((dish, index) => dish !== dishes[index])) setDishes(taken);
    const when = validateWhen();
    const read = when ? null : readDishes(taken);
    // A saved meal split again overwrites the meals already logged.
    const saved = editing && resplit ? { editing, resplit } : null;
    const split = read?.ok
      ? splitMeal({
          eaters,
          meal: { kind: "meal", day, ...(time ? { time } : {}), meal: slot },
          name,
          dishes: read.dishes,
          ids: saved ? resplitIds(saved.editing, saved.resplit, draftIds) : draftIds,
        })
      : null;
    const problem = when || (read && !read.ok ? read.error : "") || (split && !split.ok ? split.error : "");
    setError(problem);
    if (problem || !split?.ok) return;
    setSaving(true);
    try {
      await saveRecords(split.meals, saved ? resplitRemovals(saved.editing, saved.resplit, split.meals) : []);
      reset();
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (estimating || saving || estimatingDishes.current.size > 0) return;
    if (splitting) {
      await submitSplit();
      return;
    }
    // An item says what is wrong with it before the meal it adds up to does.
    const read = expanded ? readItems(items) : null;
    const problem = (read && !read.ok ? read.error : "") || validate();
    setError(problem);
    if (problem) return;
    const listed = read?.ok ? read.items : null;
    // Saved items stay with the meal, weighed or counted, as long as every
    // one of them still has its figures.
    // Items slid to zero were not eaten, so they are not part of the record.
    const served = servedItems(ingredients);
    const savedItems = listed ?? (
      hasIngredientNutrition(served) || (served.length > 0 && served.every((item) => item.nutrition))
        ? served
        : null
    );

    const savedIntake = scaledIntake(intake, parsedMacros.calories);
    const fromWords = estimatedFrom(repeat, confidence);
    setSaving(true);
    try {
      await saveDraft({
        kind: "meal",
        day,
        ...(time ? { time } : {}),
        name: name.trim(),
        meal: slot,
        macros: { ...parsedMacros, alcohol: ethanolGrams, fiber: fiberGrams },
        ...(savedIntake ? { intake: savedIntake } : {}),
        source,
        assumptions: sizedAssumptions(
          listed && itemsEdited ? withItemList(assumptions, listed) : assumptions,
          mealPercent,
          mealFull ?? 0,
        ).trim().slice(0, 3000),
        ...(savedItems ? { items: savedItems } : {}),
        ...(source === "grok" && answeredBy ? { estimator: answeredBy } : {}),
        ...(fromWords ? { estimatedFrom: fromWords } : {}),
      });
      reset();
    } finally {
      setSaving(false);
    }
  }

  const busy = estimating || saving || templateSaving || ingredientEstimates.busy;
  useKeyboardShortcuts(active && !busy && shortcutsEnabled, MEAL_SHORTCUTS, setSlot);
  useKeyboardShortcuts(active && !busy && shortcutsEnabled, { y: () => setDay(addDays(today, -1)) }, (action) => action());
  const canEstimate = grokReady && !busy && !photos.reading &&
    (description.trim().length >= 3 || photos.photos.length > 0);
  // Works from the description itself: type the meal, then ⌘E or Alt+E.
  useCommandShortcut(active && canEstimate && shortcutsEnabled, "e", () => void estimate());
  // ⌘S or Alt+S is Save meal, through the form like the button, so the same
  // checks run. Mid-estimate or mid-save it does nothing, and still keeps the
  // browser's Save Page dialog shut.
  const form = useRef<HTMLFormElement>(null);
  const canSave = !busy && estimatingDishIds.size === 0;
  useCommandShortcut(active && shortcutsEnabled, "s", () => {
    if (canSave) form.current?.requestSubmit();
  });
  // Not once there is an estimate: a queued meal saves zero macros, and would
  // throw away the figures already on the form.
  const canQueue = queueReady && conversation.length === 0 && !rejected && !splitting && !expanded;
  // Why this saved meal cannot be split by dish, if it cannot.
  const splitBlock = editing ? resplitBlock(editing) : "";
  const seeds = itemSeeds();
  const table = tableSize(dishes);
  // One identity each, so the template list is not drawn again for every key.
  const applyTemplate = useStableCallback(applyOffer);
  const saveFormAsTemplate = useStableCallback(() => void saveAsTemplate());
  const saveTemplates = useStableCallback(onSaveTemplates);
  // Filled from a template and given foods it does not have: offer to keep
  // them in it, at the bottom, where the meal is about to be saved. Only for
  // the one template "Update this template" would write.
  const keptTemplate = kept && who === kept.athlete && !splitting && !expanded
    ? templates?.[kept.athlete]?.find((template) => template.id === kept.id)
    : undefined;
  const additions = keptTemplate ? templateAdditions(keptTemplate.items, ingredients) : [];

  function closeRefine() {
    setRefineOpen(false);
    setJustFinished(false);
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4 pb-4">
      {/* Fieldsets, not one: the form locks while an estimate runs, and
          Stop and the background estimate between them must not. Nor must
          New meal, which sets this one aside to go on estimating. */}
      {editing || dirty || draft ? (
      <fieldset disabled={saving || templateSaving} className="min-w-0 space-y-4">
        {/* At the very top: each estimator's macros, to correct, and how much it counts. */}
        {!splitting && !estimating ? (
          <EstimatorWeights
            answers={partials}
            included={chosen}
            weights={weights}
            ethanol={showEthanol}
            onToggle={toggleProvider}
            onWeight={changeWeight}
            onFigure={changeAnswerFigure}
          />
        ) : null}
        {editing ? (
          <div
            {...athleteOutline(who, "muted")}
            className="flex items-center justify-between gap-3 rounded-2xl border bg-muted/50 p-3"
          >
            <p className="text-xs">
              Editing <span className="font-medium">{editing.name}</span>
              {draft ? <span className="text-muted-foreground"> · unsaved changes restored</span> : null}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={estimating}
              onClick={() => {
                finish(true);
                onCancelEdit?.();
              }}
            >
              Cancel
            </Button>
          </div>
        ) : dirty || draft ? (
          <div className="flex flex-wrap items-center justify-end gap-2 rounded-2xl border bg-muted/50 p-3">
            <div className="flex gap-1.5">
              {/* Keeps writing its draft: set aside mid-estimate, this form
                  stays mounted until the answer is in it. */}
              <Button type="button" variant="ghost" size="xs" onClick={() => onStartNew?.()}>
                New meal
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={estimating}
                onClick={() => {
                  finish(true);
                  (onDiscard ?? onStartNew)?.();
                }}
              >
                Discard draft
              </Button>
            </div>
          </div>
        ) : null}
      </fieldset>
      ) : null}

      {splitting && !describing && prompt ? (
        <CollapsibleCard
          name="original prompt"
          defaultOpen={false}
          className="p-4 sm:p-5"
          heading={<h3 className="mb-3 text-sm font-semibold group-data-[collapsed]:mb-0">What you wrote</h3>}
          mini={prompt}
        >
          <p className="whitespace-pre-wrap break-words text-sm">{prompt}</p>
        </CollapsibleCard>
      ) : null}

      {splitting && !describing ? (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
            <section
              {...athleteOutline(who)}
              aria-label="Dishes"
              className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5"
            >
              <h3 className="text-sm font-semibold">Dishes</h3>
              <MealDishes
                dishes={dishes}
                ethanol={showEthanol}
                grokReady={grokReady}
                estimating={estimatingDishIds}
                disabled={busy}
                errors={dishErrors}
                onDish={changeDish}
                onEstimate={(id) => void estimateDish(id)}
                onExpand={expandDishItems}
                onRemove={removeDish}
                onAdd={() => {
                  setDishes((current) => [...current, emptyDish(newId())]);
                  setError("");
                }}
              />
            </section>
            <section {...athleteOutline(who)} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
              <Field label="Meal">
                <Input
                  value={name}
                  maxLength={300}
                  placeholder={dishes.map((dish) => dish.name.trim()).filter(Boolean).join(", ") || "Named after its dishes"}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError("");
                  }}
                />
              </Field>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Meal size, every dish together</p>
                <SizeSlider
                  label="Meal size"
                  percent={table.percent}
                  full={table.full}
                  disabled={busy}
                  onPercent={resizeTable}
                />
              </div>
              <DishShares dishes={dishes} eaters={eaters} />
              {editing && resplit ? (
                <p className="text-[11px] text-muted-foreground">{resplitNote(editing, resplit)}</p>
              ) : null}
            </section>
        </fieldset>
      ) : (
      <section {...athleteOutline(who)} className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">Describe it</h3>
            {grokReady ? null : (
              <p className="text-[11px] text-muted-foreground">
                The estimator is not connected, so enter the macros yourself below.
              </p>
            )}
          </div>
          <Textarea
            aria-label="Meal description"
            value={description}
            maxLength={4000}
            rows={3}
            placeholder={photos.photos.length > 1
              ? "Anything the photos do not show: portions, oil, what is inside"
              : photos.photos.length
                ? "Anything the photo does not show: portions, oil, what is inside"
                : "Two eggs, 80 g oats with milk, banana, flat white"}
            onChange={(event) => {
              setDescription(event.target.value);
              setIngredients([]);
              setRejected(false);
            }}
          />
          {grokReady ? <MealPhotos state={photos} held={Boolean(heldPhotos)} active={active} disabled={busy} /> : null}
          {!splitting && !expanded && hasIngredientNutrition(ingredients) ? (
            <IngredientWeights
              items={ingredients}
              canAdd={grokReady}
              adding={ingredientEstimates.busy}
              error={ingredientEstimates.error}
              onAmount={changeIngredient}
              onRemove={removeIngredient}
              onAdd={ingredientEstimates.add}
              onWeigh={ingredientEstimates.weigh}
            />
          ) : kept && !splitting && !expanded ? (
            <p className="text-xs text-muted-foreground">
              Estimate this template once to save nutrition for each weighed ingredient.
            </p>
          ) : null}
        </fieldset>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={!canEstimate}
          onClick={() => estimate()}
        >
          <Sparkles />
          {estimating ? "Estimating…" : "Estimate macros"}
        </Button>
        {estimating && partials.length > 0 ? (
          <div className="space-y-2" role="region" aria-label="Provisional estimate">
            <p className="text-sm text-muted-foreground">Provisional answer available. Use the answers received so far, or wait for the remaining estimators.</p>
            <Button type="button" className="w-full" onClick={() => acceptProvisional.current?.()}>Use this estimate</Button>
          </div>
        ) : null}
        {estimating ? (
          <Button type="button" variant="outline" className="w-full" onClick={() => stopper.current?.abort()}>
            <Square />
            Stop estimate
          </Button>
        ) : null}
        {canQueue ? (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={saving || templateSaving || photos.reading ||
              (description.trim().length < 3 && photos.photos.length === 0 && !heldPhotos)}
            onClick={queueForLater}
          >
            <Clock />
            {saving ? "Saving…" : "Save and estimate in background"}
          </Button>
        ) : null}
        {editing && !resplit ? (
          splitBlock ? (
            <p className="text-[11px] text-muted-foreground">{splitBlock}</p>
          ) : (
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={splitSaved}>
              <Split />
              Split by dish
            </Button>
          )
        ) : who === "both" ? (
          <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={splitByDish}>
            <Split />
            Split by dish
          </Button>
        ) : null}
        {describing && !resplit ? (
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            disabled={busy}
            onClick={() => {
              setUnsplit(true);
              setError("");
            }}
          >
            <Copy />
            Same meal for each of you
          </Button>
        ) : null}

      </section>
      )}

      {/* Describing the meal comes first; the templates and when it was eaten
          follow, since both start out right for most meals. */}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {splitting && !describing ? null : (
        <MealTemplateList
          loggingFor={who}
          templates={templates}
          meals={meals}
          today={today}
          grokReady={grokReady}
          disabled={estimating || saving || templateSaving}
          showOffers={!editing}
          formLabel={
            who !== "both" && kept?.athlete === who
              ? "Update this template"
              : "Save this meal as a template"
          }
          onApply={applyTemplate}
          onSaveForm={describing ? undefined : saveFormAsTemplate}
          onSaveTemplates={saveTemplates}
        />
        )}
        <section {...athleteOutline(who)} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
          <Choice
            label="Athlete"
            value={who}
            onChange={(next) => {
              // An edit is one record. Switching here would move the header and
              // leave the open meal looking like it changed athlete.
              if (!editing) onLoggingFor(next);
            }}
            options={(editing && !resplit
              ? (["hippos", "gators"] as const)
              : (["hippos", "gators", "both"] as const)
            ).map((key) => ({
              value: key,
              label: key === "both" ? "Both" : ATHLETES[key].name,
              outline: key,
            }))}
          />
          <Choice
            label="Sitting"
            value={slot}
            onChange={setSlot}
            options={MEALS.map((value) => ({ value, label: value }))}
            fit
          />
          <DayButtons today={today} day={day} onChange={setDay} time={time} onTimeChange={setTime} />
        </section>
      </fieldset>

      {/* A meal for both shows its dishes, not the answers, so who gave
          nothing is said here instead. */}
      {splitting ? <Missed missed={missed} /> : null}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {splitting ? null : (
        <>

        {/* With each estimator's answer listed under Answers so far, the
            assumptions would only say it all again, so only the reply stays. */}
        {partials.length > 0 ? (
          conversation.length > 0 ? (
            <Button
              ref={replyButton}
              type="button"
              variant="outline"
              className="w-full"
              disabled={!grokReady}
              onClick={() => setRefineOpen(true)}
            >
              <MessageCircle />
              Reply to estimate
            </Button>
          ) : null
        ) : assumptions || conversation.length > 0 ? (
          <section
            {...athleteOutline(who)}
            aria-label="Review estimate"
            className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5"
          >
            <h3 className="text-sm font-semibold">Review the assumptions</h3>
            <Field label="Assumptions">
              <Textarea
                value={assumptions}
                maxLength={3000}
                rows={4}
                onChange={(event) => setAssumptions(event.target.value)}
              />
            </Field>
            {conversation.length > 0 ? (
              <Button
                ref={replyButton}
                type="button"
                variant="outline"
                className="w-full"
                disabled={!grokReady}
                onClick={() => setRefineOpen(true)}
              >
                <MessageCircle />
                Reply to estimate
              </Button>
            ) : null}
          </section>
        ) : null}

        {!refineOpen ? (
          <SoFar partials={partials} included={estimating ? undefined : chosen} />
        ) : null}
        {!refineOpen ? <Missed missed={missed} /> : null}
        <section
          {...athleteOutline(who)}
          aria-label="Meal figures"
          className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5"
        >
          <Field label="Meal">
            <Input
              value={name}
              maxLength={300}
              placeholder="Oats, eggs and coffee"
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          {showEthanol ? (
            <Field label="Ethanol (g)">
              <Input
                value={shownEthanol}
                inputMode="decimal"
                placeholder="0"
                readOnly={expanded}
                className={expanded ? "bg-muted/50" : undefined}
                onChange={(event) => {
                  const text = event.target.value;
                  setEthanol(text);
                  setMealScale((current) => rescaleFigure(current, "ethanol", text));
                  markManual();
                }}
              />
            </Field>
          ) : null}
          <div className="grid grid-cols-3 gap-3">
            {MACRO_FIELDS.slice(0, 3).map(({ key, label, unit }) => (
              <Field key={key} label={`${label} (${unit})`}>
                <Input
                  value={shownMacros[key]}
                  inputMode="decimal"
                  placeholder="0"
                  readOnly={expanded}
                  className={expanded ? "bg-muted/50" : undefined}
                  onChange={(event) => setMacro(key, event.target.value)}
                />
              </Field>
            ))}
            <Field label="Fiber (g)">
              <Input
                value={shownFiber}
                inputMode="decimal"
                placeholder="0"
                readOnly={expanded}
                className={expanded ? "bg-muted/50" : undefined}
                onChange={(event) => {
                  const text = event.target.value;
                  setFiber(text);
                  setMealScale((current) => rescaleFigure(current, "fiber", text));
                  markManual();
                }}
              />
            </Field>
            {MACRO_FIELDS.slice(3).map(({ key, label, unit }) => (
              <Field key={key} label={`${label} (${unit})`}>
                <Input
                  value={shownMacros[key]}
                  inputMode="decimal"
                  placeholder="0"
                  readOnly={expanded}
                  className={expanded ? "bg-muted/50" : undefined}
                  onChange={(event) => setMacro(key, event.target.value)}
                />
              </Field>
            ))}
          </div>
          <SizeSlider label="Meal size" percent={mealPercent} full={mealFull} disabled={busy} onPercent={resizeMeal} />
          {expanded ? (
            <p className="text-[11px] text-muted-foreground">
              The items below add up to these. Change an item to change the meal.
            </p>
          ) : null}

          {canCheckCalories ? (
            <div className="space-y-2 rounded-xl border bg-muted/40 p-3">
              <div role="status" aria-live="polite" aria-atomic="true" className="space-y-1">
                <p className="text-xs font-medium">
                  Rough macro estimate: {formatCalories(breakdown.total)} kcal
                </p>
                <p className="text-xs text-muted-foreground">
                  {[
                    `Protein ${formatCalories(breakdown.protein)}`,
                    `carbs ${formatCalories(breakdown.carbs)}`,
                    ...(breakdown.fiber > 0 ? [`fiber ${formatCalories(breakdown.fiber)}`] : []),
                    `fat ${formatCalories(breakdown.fat)}`,
                    ...(showEthanol ? [`ethanol ${formatCalories(breakdown.alcohol)}`] : []),
                  ].join(" + ")} kcal
                </p>
                <p className="text-xs text-muted-foreground">
                  {parsedMacros.calories === breakdown.total
                    ? "Your calorie total equals this rough estimate."
                    : `Your calorie total is ${formatCalories(Math.abs(parsedMacros.calories - breakdown.total))} kcal ${parsedMacros.calories > breakdown.total ? "above" : "below"} this rough estimate.`}
                </p>
              </div>
            </div>
          ) : null}

          {confidence || answeredBy ? (
            <p className="text-xs text-muted-foreground">
              {answeredBy === "average" ? (
                "Averaged across estimators"
              ) : answeredBy ? (
                <>
                  Answered by <span className="font-medium">{ESTIMATORS[answeredBy]}</span>
                </>
              ) : null}
              {confidence ? (
                <>
                  {answeredBy ? " · " : null}
                  Confidence: <span className="font-medium">{confidence}</span>
                </>
              ) : null}
              {adjusted ? " · saved as your own numbers after your edit" : null}
            </p>
          ) : null}
          {repeat?.from && source === "grok" ? (
            <RepeatNotice from={repeat.from} today={today} disabled={busy} onFresh={() => void estimate(undefined, true)} />
          ) : null}
          {expanded ? (
            <Button type="button" variant="outline" className="w-full" onClick={collapseItems}>
              <ChevronsDownUp />
              Collapse into one meal
            </Button>
          ) : seeds.length >= 2 ? (
            <Button type="button" variant="outline" className="w-full" onClick={() => expandItems(seeds)}>
              <ChevronsUpDown />
              Expand into {seeds.length} items
            </Button>
          ) : null}
        </section>
        {expanded ? (
          <section
            {...athleteOutline(who)}
            aria-label="Items"
            className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5"
          >
            <h3 className="text-sm font-semibold">Items</h3>
            <MealItems
              items={items}
              ethanol={showEthanol}
              onItem={(id, change) =>
                changeItems((current) => current.map((item) => (item.id === id ? change(item) : item)))}
              onRename={(id, itemName) => {
                // A new name lists the items again, and leaves the figures the estimate's.
                setItems((current) => current.map((item) => (item.id === id ? { ...item, name: itemName } : item)));
                setItemsEdited(true);
              }}
              onAnchor={(id) =>
                setItems((current) => current.map((item) => (item.id === id ? anchorItem(item) : item)))}
              onRemove={(id) => changeItems((current) => current.filter((item) => item.id !== id))}
              onAdd={() => changeItems((current) => [...current, emptyItem(newId())])}
            />
          </section>
        ) : null}
        </>
        )}

        {kept && keptTemplate && additions.length > 0 ? (
          <TemplateSuggestion
            athlete={kept.athlete}
            templateName={keptTemplate.name}
            additions={additions}
            saving={templateSaving}
            onUpdate={() => void saveAsTemplate()}
          />
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <Button type="submit" size="lg" className="w-full" disabled={saving || estimatingDishIds.size > 0}>
          {saving ? "Saving…" : editing ? "Update meal" : "Save meal"}
        </Button>
      </fieldset>
      <Dialog
        open={active && refineOpen}
        onOpenChange={(open) => {
          setRefineOpen(open);
          if (!open) setJustFinished(false);
        }}
      >
        <DialogContent
          className="flex max-h-[85dvh] flex-col p-4 sm:p-6"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (active) replyButton.current?.focus();
          }}
        >
          <DialogHeader className="shrink-0 pr-6 text-left">
            <DialogTitle>{justFinished ? "Estimate updated" : "Refine estimate"}</DialogTitle>
          </DialogHeader>
          <div
            ref={conversationLog}
            role="log"
            aria-label="Estimate conversation"
            aria-live="polite"
            aria-relevant="additions"
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain rounded-xl border bg-muted/20 p-3"
          >
            <div className="ml-6 rounded-xl bg-accent p-3 text-sm">
              <p className="mb-1 text-xs font-semibold">Meal description</p>
              <p className="whitespace-pre-wrap break-words">{description || name}</p>
            </div>
            {conversation.map((turn, index) => {
              const finished = justFinished && index === conversation.length - 1;
              return (
                <div key={index} className="space-y-2">
                  {turn.reply ? (
                    <div className="ml-6 rounded-xl bg-accent p-3 text-sm">
                      <p className="mb-1 text-xs font-semibold">You</p>
                      <p className="whitespace-pre-wrap break-words">{turn.reply}</p>
                    </div>
                  ) : null}
                  <div className={`mr-3 rounded-xl border bg-card p-3 text-sm${finished ? " border-primary" : ""}`}>
                    <p className="mb-1 text-xs font-semibold">
                      {finished ? "Estimator · finished" : "Estimator"}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {turn.estimate.assumptions || "No assumptions supplied."}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {figuresOf(turn.estimate)}
                    </p>
                  </div>
                </div>
              );
            })}
            {estimating ? <SoFar partials={partials} /> : null}
            {estimating && partials.length > 0 ? (
              <Button type="button" onClick={() => acceptProvisional.current?.()}>Use this estimate</Button>
            ) : null}
            {estimating ? <Missed missed={missed} /> : null}
          </div>
          {estimating ? (
            <p role="status" className="shrink-0 text-sm text-muted-foreground">
              Re-estimating with your reply…
            </p>
          ) : justFinished ? (
            <div className="shrink-0 space-y-2">
              <p role="status" className="rounded-xl border bg-muted/40 px-3 py-2 text-sm font-medium">
                Finished responding. Back to the meal for the new numbers.
              </p>
              <Button
                ref={doneButton}
                type="button"
                size="lg"
                className="w-full"
                onClick={closeRefine}
              >
                <Check />
                Done, back to meal
              </Button>
            </div>
          ) : null}
          <div className="shrink-0 space-y-2">
            <Label htmlFor="estimate-reply">Your reply</Label>
            <Textarea
              id="estimate-reply"
              value={reply}
              maxLength={REPLY_LIMIT}
              rows={3}
              disabled={estimating || saving}
              placeholder="It was 150 g of cooked rice, with no oil. Or: why is the fat so high?"
              onChange={(event) => {
                setReply(event.target.value);
                setReplyError("");
                setJustFinished(false);
              }}
            />
            {conversationFull ? (
              <p className="text-xs text-muted-foreground">
                This conversation is full. Add the final details to the meal description and estimate again.
              </p>
            ) : null}
            {replyError ? (
              <p role="alert" className="text-sm text-destructive">
                {replyError}
              </p>
            ) : null}
          </div>
          {justFinished ? null : (
            <DialogFooter className="shrink-0">
              <Button type="button" variant="outline" onClick={closeRefine}>
                Back to meal
              </Button>
              {estimating ? (
                <Button type="button" variant="outline" onClick={() => stopper.current?.abort()}>
                  <Square />
                  Stop
                </Button>
              ) : null}
              <Button type="button" disabled={!canReply} onClick={() => estimate(reply.trim())}>
                <Sparkles />
                {estimating ? "Re-estimating…" : "Send & re-estimate"}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </form>
  );
}
