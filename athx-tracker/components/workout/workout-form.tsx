"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Sparkles, X } from "lucide-react";
import { DayButtons, Field } from "@/components/form-controls";
import { WorkoutDictation } from "@/components/workout/workout-dictation";
import { DEFAULT_SETS, LIFTS, defaultReps, stationUnit } from "@/lib/exercises";
import { lastLift, type LastLift } from "@/lib/last-lift";
import type { AlignedDraft } from "@/lib/lift-stations";
import { alignWorkoutDraft } from "@/lib/movement-match";
import { draftBodyweights, workoutDraftSchema, type WorkoutDraft } from "@/lib/workout-draft";
import {
  burnBasis, burnRequest, isBurnBasis, redoneBurnNotice, redoStaleBurns, type BurnAnswer, type RedoneBurns,
} from "@/lib/workout-burn";
import { toast } from "sonner";
import type { BodyweightHistory } from "@/lib/bodyweight";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { athleteOutline, type AthleteOutline } from "@/lib/athlete-outline";
import { useCommandShortcut, useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { addDays, api, formatDay, message, newId } from "@/lib/client";
import { bothOf, isText, oneOf, textOf, type Draft } from "@/lib/drafts";
import { useFormDraft } from "@/hooks/use-form-draft";
import { SetupLink } from "@/components/setup-link";
import { setupField } from "@/lib/setup-link";
import {
  ATHLETES,
  METCON,
  PRESETS,
  categoryShape,
  newSessionType,
  clockTime,
  defaultContext,
  isClockTime,
  presetElapsed,
  presetTitle,
  sessionSeconds,
  formatTime,
  parseTime,
  typedClock,
  displayLoad,
  liftTop,
  isDistanceUnit,
  metconLoadText,
  parseLoad,
  reunitLoad,
  segmentBlock,
  standardLoad,
  type Block,
  type DistanceUnit,
  type Segment,
  type WeightUnit,
  type Workout,
} from "@/lib/domain";
import {
  CATEGORIES,
  SAVED_CATEGORIES,
  UNITS,
  asPrescribed,
  blankEntry,
  blankLift,
  blankLiftSide,
  blankSet,
  boxOf,
  circuitStation,
  convertedDistance,
  dateTitle,
  entriesFor,
  entriesForBoth,
  exerciseName,
  fitLift,
  fitPicker,
  liftChoice,
  listedFor,
  loadable,
  loadBoxOf,
  metconStations,
  num,
  seconds,
  seedCount,
  sideOf,
  stationGroups,
  stationsFor,
  toChoice,
  type Entry,
  type Format,
  type LiftRow,
  type LiftSide,
  type SetDraft,
  type Side,
  type Station,
} from "./form-model";
import { LiftSets } from "./lift-sets";
import { Column, Panel } from "./panel";
import { DistanceUnits, ExercisePicker, FormatButtons } from "./pickers";

export function WorkoutForm({
  today,
  sides,
  weightUnit,
  grokReady,
  active = true,
  shortcutsEnabled = false,
  workouts = [],
  bodyweights,
  onLoggingFor,
  draftId,
  editing,
  draft: resumed,
  onCancelEdit,
  onStartNew,
  onSave,
  onEstimateComplete,
}: {
  today: string;
  sides: readonly Side[];
  /** The sessions the phone holds, newest first: where a lift's last time comes from. */
  workouts?: readonly Workout[];
  /** Every weigh-in, for the weight the AI works a burn out from. */
  bodyweights?: BodyweightHistory;
  /** The header's switch. The boxes follow it, whatever they were typed in. */
  weightUnit: WeightUnit;
  grokReady: boolean;
  active?: boolean;
  shortcutsEnabled?: boolean;
  /** Hippos, Gators, or both. The header switch and these buttons are one choice. */
  onLoggingFor: (next: "hippos" | "gators" | "both") => void;
  /** The draft this form writes, held for this tab while it is mounted. */
  draftId?: string;
  editing?: Workout | null;
  /** What was typed here before and not saved, which the form opens with. */
  draft?: Draft | null;
  onCancelEdit?: () => void;
  /** Set this session aside in Drafts and start a fresh one. */
  onStartNew?: () => void;
  onSave: (batch: Workout[]) => Promise<void>;
  onEstimateComplete?: (error?: string) => void;
}) {
  // A draft's fields win over the entry being edited: they are what was
  // typed since. Its loads are in the unit it was typed in, which comes too.
  const from = resumed?.state ?? null;
  // The unit every box here is in. It follows the header's switch, below; a
  // draft opens in the unit it was typed in and is converted from there.
  const [unit, setUnit] = useState<WeightUnit>(oneOf(from?.unit, ["kg", "lb"] as const) ?? weightUnit);
  // Editing is one athlete's record, so it fills that athlete's column alone.
  // The parent remounts on a change of target, so these initialisers are enough.
  const editSide = editing ? sideOf(editing.athlete) : null;

  const [day, setDay] = useState(textOf(from?.day, editing?.day ?? today));
  // D is Today here only: on the Meal tab it is Dinner.
  useKeyboardShortcuts(active && shortcutsEnabled, {
    d: () => setDay(today),
    y: () => setDay(addDays(today, -1)),
  }, (action) => action());
  // A new session starts at the clock; an older one without a time stays without.
  const [time, setTime] = useState(textOf(from?.time, editing ? editing.time ?? "" : clockTime()));
  const [title, setTitle] = useState(textOf(from?.title, editing?.title ?? ""));
  const [category, setCategory] = useState<Workout["category"]>(
    oneOf(from?.category, SAVED_CATEGORIES) ?? editing?.category ?? newSessionType(workouts, sides),
  );
  const [customCategory, setCustomCategory] = useState(
    textOf(from?.customCategory, editing?.customCategory ?? ""),
  );
  // An open edit is one record. These name that record. A new session follows
  // the header, and the format buttons are that switch: one person is solo,
  // Pairs is both.
  const [recordSide, setRecordSide] = useState<Side>(
    oneOf(from?.recordSide, ["hippos", "gators"] as const) ?? editSide ?? "hippos",
  );
  const [recordContext, setRecordContext] = useState<Workout["context"]>(
    oneOf(from?.recordContext, ["solo", "pairs"] as const) ?? editing?.context ?? "solo",
  );
  const format: Format = editing
    ? recordContext === "pairs"
      ? "pairs"
      : recordSide
    : sides.length > 1
      ? "pairs"
      : sides[0];
  const outline: AthleteOutline = format === "pairs" ? "both" : format;
  const context: Workout["context"] = editing
    ? recordContext
    : defaultContext(sides.length);
  // Switching person on an edit keeps the original athlete when the side did
  // not change, so a legacy team record is not rewritten just by opening it.
  const athleteForEdit: Workout["athlete"] =
    editing && editSide && recordSide === editSide ? editing.athlete : recordSide;
  const columns: readonly Side[] = editing ? [recordSide] : sides;
  const [stations, setStations] = useState<Station[]>(() =>
    Array.isArray(from?.stations)
      ? (from.stations as Station[]).map(fitPicker)
      : editing
      ? editing.segments.map((segment) => {
          const block = segmentBlock(editing, segment);
          // Before sessions could mix, every MetCon station was a circuit one.
          const fixed =
            !segment.standalone &&
            METCON.some((station) => station.name === segment.name) &&
            (editing.category === "MetCon" ||
              (editing.category === "Mixed" && block === "metcon" && asPrescribed(segment)));
          return {
            ...(fixed ? { name: segment.name, custom: "" } : toChoice(segment.name, listedFor(block))),
            unit: segment.unit,
            // Any other station saved its work as its target, which is no target.
            target: fixed || segment.target > segment.completed ? String(segment.target) : "",
            block,
            fixed,
          };
        })
      : stationsFor(category),
  );
  const [entries, setEntries] = useState<Record<Side, Entry[]>>(() => {
    const typed = bothOf(from?.entries, (item): item is Entry[] => Array.isArray(item));
    if (typed) return typed;
    if (!editing || !editSide)
      return entriesForBoth(stationsFor(category), weightUnit);
    const mine = editing.segments.map((segment) => ({
      completed: segment.completed ? String(segment.completed) : "",
      time: segment.seconds ? formatTime(segment.seconds) : "",
      load: segment.kg ? displayLoad(segment.kg, weightUnit) : "",
      savedKg: segment.kg,
    }));
    const empty = editing.segments.map(() => blankEntry());
    return editSide === "gators"
      ? { hippos: empty, gators: mine }
      : { hippos: mine, gators: empty };
  });
  const [elapsed, setElapsed] = useState<Record<Side, string>>(() =>
    bothOf(from?.elapsed, isText) ?? (editing && editSide
      ? {
        hippos: "",
        gators: "",
        // Zero was never recorded, so the box stays empty rather than reading 0:00.
        [editSide]: editing.seconds > 0 ? formatTime(editing.seconds) : "",
      }
      : { hippos: "", gators: "" }),
  );
  const [kcal, setKcal] = useState<Record<Side, string>>(() =>
    bothOf(from?.kcal, isText) ?? {
      hippos: "",
      gators: "",
      ...(editing && editSide && editing.kcal ? { [editSide]: String(editing.kcal) } : {}),
    },
  );
  // Each athlete's AI burn in the box, as the workout it was worked out for
  // (burnBasis): a saved session's own, or "" until the form has drawn the
  // workout AI just filled. Null for a box AI did not fill or that was typed
  // over. Save works a burn out again once the workout no longer matches.
  const [aiBurn, setAiBurn] = useState<Record<Side, string | null>>(() =>
    bothOf(from?.aiBurn, isBurnBasis) ?? {
      hippos: null,
      gators: null,
      ...(editing && editSide && editing.kcal && editing.kcalSource === "ai"
        ? { [editSide]: burnBasis(editing) }
        : {}),
    },
  );
  const [lifts, setLifts] = useState<LiftRow[]>(() => {
    if (Array.isArray(from?.lifts) && from.lifts.length > 0) return (from.lifts as LiftRow[]).map(fitLift);
    if (!editing || !editSide || editing.lifts.length === 0) return [blankLift()];
    return editing.lifts.map((lift) => ({
      ...blankLift(),
      ...liftChoice(lift.name),
      [editSide]: {
        kg: loadBoxOf(lift.kg, weightUnit),
        sets: boxOf(lift.sets ?? 1),
        reps: boxOf(lift.reps),
        savedKg: lift.kg,
        advanced: Boolean(lift.detail?.length),
        detail: (lift.detail ?? []).map((set) => ({
          kg: loadBoxOf(set.kg, weightUnit),
          reps: boxOf(set.reps),
          savedKg: set.kg,
          ...(set.failed ? { failed: true } : {}),
        })),
      },
    }));
  });
  const [capHit, setCapHit] = useState<Record<Side, boolean>>(() =>
    bothOf(from?.capHit, (item): item is boolean => typeof item === "boolean") ?? {
      hippos: false,
      gators: false,
      ...(editing && editSide ? { [editSide]: Boolean(editing.capHit) } : {}),
    },
  );
  const [goal, setGoal] = useState(textOf(from?.goal, editing?.goal ? formatTime(editing.goal) : ""));
  const fatigue = editing?.fatigue ?? 10;
  const transition = editing ? String(editing.transition) : "";
  const [notes, setNotes] = useState(textOf(from?.notes, editing?.notes ?? ""));
  const [error, setError] = useState("");
  const [invalidSide, setInvalidSide] = useState<Side | null>(null);
  // Stable across attempts. The endpoint upserts on id, so a retry after a
  // half-failed save corrects the entry that landed rather than adding a
  // second one beside it. New ids only once the whole submit is through.
  const [draftIds, setDraftIds] = useState(() => bothOf(from?.draftIds, isText) ?? {
    hippos: newId(),
    gators: newId(),
  });
  const [saving, setSaving] = useState(false);
  const [redoingBurn, setRedoingBurn] = useState(false);
  const [description, setDescription] = useState(textOf(from?.description, ""));
  const [drafting, setDrafting] = useState(false);
  const [listening, setListening] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [draftNotice, setDraftNotice] = useState(textOf(from?.draftNotice, ""));
  // Everything typed, kept on this phone as it changes. Busy and error states
  // are the moment's, not the session's, so they stay out.
  const { dirty, finish } = useFormDraft({
    kind: "session",
    draftId,
    draft: resumed,
    editing: editing ?? null,
    who: editing ? recordSide : sides.length > 1 ? "both" : sides[0],
    snapshot: JSON.stringify({
      unit, day, time, title, category, customCategory, recordSide, recordContext,
      stations, entries, elapsed, kcal, aiBurn, lifts, capHit, goal, notes, draftIds, description, draftNotice,
    }),
    summary: title.trim() || "Untitled session",
    detail: category === "Other" && customCategory.trim() ? customCategory.trim() : category,
  });
  const draftRequest = useRef<AbortController | null>(null);
  const columnKey = columns.join(",");
  // A response for the old athlete selection must never fill the new one.
  useEffect(() => () => { draftRequest.current?.abort(); }, [columnKey]);

  const canFill = grokReady && !drafting && !listening && !saving && description.trim().length >= 3;
  // The same chord as Estimate macros on the Meal tab: ⌘E or Alt+E.
  useCommandShortcut(active && canFill && shortcutsEnabled, "e", () => void fillWorkout());
  // ⌘S or Alt+S is Save session, through the form like the button. While AI
  // fills it or it saves, the chord does nothing and the browser's stays shut.
  const form = useRef<HTMLFormElement>(null);
  const canSave = !drafting && !listening && !saving;
  useCommandShortcut(active && shortcutsEnabled, "s", () => {
    if (canSave) form.current?.requestSubmit();
  });

  async function fillWorkout() {
    setDraftError("");
    setDraftNotice("");
    setDrafting(true);
    const controller = new AbortController();
    draftRequest.current = controller;
    try {
      const result = await api<{ draft: WorkoutDraft; provider?: string }>("/api/workout-draft", {
        method: "POST", signal: controller.signal,
        body: JSON.stringify({
          description: description.trim(), athletes: columns, weightUnit: unit,
          bodyweightKg: draftBodyweights(bodyweights, columns, day),
        }),
      });
      if (controller.signal.aborted) return;
      const draft = alignWorkoutDraft(workoutDraftSchema.parse(result.draft));
      const string = (value: number | null) => value === null ? "" : String(value);
      const time = (value: number | null) => value === null || value === 0 ? "" : formatTime(value);
      const load = (value: number | null) => value === null ? "" : displayLoad(value, unit);
      // A matched ATHX station is the circuit's own row, including the standard
      // load when the description never named one. One described as a lift is
      // work of its own, not the circuit's.
      const asCircuit = (station: AlignedDraft["stations"][number]) => {
        if (station.fromLift) return false;
        const circuit = METCON.find((item) => item.name === station.name);
        return Boolean(circuit) && station.block === "metcon" && circuit?.unit === station.unit;
      };
      const nextStations: Station[] = draft.stations.map(station => {
        const fixed = asCircuit(station);
        return {
          ...(fixed ? { name: station.name, custom: "" } : toChoice(station.name, listedFor(station.block))),
          // Only the circuit's stations keep a target; any other is what was done.
          unit: station.unit, target: fixed ? String(station.target) : "", block: station.block, fixed,
        };
      });
      const nextEntries = (side: Side): Entry[] => draft.stations.map(station => {
        if (!columns.includes(side)) return blankEntry();
        const circuit = asCircuit(station) ? METCON.find((item) => item.name === station.name) : undefined;
        const prescribed = circuit?.kg?.[side];
        return {
          completed: string(station[side].completed), time: time(station[side].seconds),
          load: prescribed !== undefined && station[side].kg === null ? standardLoad(prescribed, unit) : load(station[side].kg),
          ...(prescribed !== undefined && station[side].kg === null
            ? { prefilled: true }
            : { savedKg: station[side].kg ?? undefined }),
        };
      });
      const nextLiftSide = (side: Side, lift: WorkoutDraft["lifts"][number]): LiftSide => {
        if (!columns.includes(side)) return blankLiftSide();
        const { detail = [], ...whole } = lift[side];
        // Sets that differed open a row each, and so does a failed one, since only a row has
        // the failed box. Sets that were all the same and all made are the one line.
        const same = detail.every(set => set.kg === detail[0].kg && set.reps === detail[0].reps && !set.failed);
        if (!same) return {
          kg: "", sets: "", reps: "", advanced: true,
          detail: detail.map(set => ({
            kg: load(set.kg), reps: string(set.reps), savedKg: set.kg ?? undefined,
            ...(set.failed ? { failed: true } : {}),
          })),
        };
        const line = detail.length ? { kg: detail[0].kg, sets: detail.length, reps: detail[0].reps } : whole;
        return {
          kg: load(line.kg), sets: string(line.sets), reps: string(line.reps),
          savedKg: line.kg ?? undefined,
          advanced: false,
          detail: [],
        };
      };
      // The Endurance panel labels its boxes as a run. Other endurance activities
      // use Mixed so their names and units remain visible and editable.
      setCategory(draft.category === "Endurance" && draft.stations.some(s => s.name !== "Run" || !isDistanceUnit(s.unit))
        ? "Mixed" : draft.category);
      setTitle(draft.title);
      setCustomCategory(draft.customCategory);
      setStations(nextStations);
      setEntries({ hippos: nextEntries("hippos"), gators: nextEntries("gators") });
      setLifts(draft.lifts.length ? draft.lifts.map(lift => ({
        ...liftChoice(lift.name), hippos: nextLiftSide("hippos", lift), gators: nextLiftSide("gators", lift),
      })) : [blankLift()]);
      setElapsed({
        hippos: columns.includes("hippos") ? time(draft.elapsed.hippos) : "",
        gators: columns.includes("gators") ? time(draft.elapsed.gators) : "",
      });
      setNotes([draft.notes, draft.assumptions].filter(Boolean).join("\n\n").slice(0, 2000));
      // An estimator from before burns sends none, and the MET estimate stands.
      const burned = (side: Side) => columns.includes(side) ? string(draft.burn?.[side] ?? null) : "";
      setKcal({ hippos: burned("hippos"), gators: burned("gators") });
      setAiBurn({ hippos: burned("hippos") ? "" : null, gators: burned("gators") ? "" : null });
      setGoal("");
      setCapHit({ hippos: false, gators: false });
      setInvalidSide(null);
      setError("");
      setDraftNotice(`Workout filled. Review the fields below before saving.${draft.assumptions ? ` ${draft.assumptions}` : ""}`);
      onEstimateComplete?.();
    } catch (problem) {
      const error = controller.signal.aborted
        ? "The athlete selection changed. Fill the workout again for the selected athletes."
        : message(problem);
      setDraftError(error);
      onEstimateComplete?.(error);
    } finally {
      setDrafting(false);
      draftRequest.current = null;
    }
  }
  const elapsedRefs = useRef<Record<Side, HTMLInputElement | null>>({
    hippos: null,
    gators: null,
  });

  const { usesStations: shapeStations, usesLifts, usesCustomStations, isRun, isMixed, takesGoal } =
    categoryShape(category);
  // A session saved before Solidcore and tennis stopped listing stations
  // keeps the ones it has, so an edit neither hides nor drops them.
  const usesStations = shapeStations || stations.length > 0;
  // Whether the session has MetCon work to have been capped on.
  const hasMetcon = usesStations && stations.some((s) => s.block === "metcon") &&
    (category === "MetCon" || isMixed);

  /** Distance covered is the target: a run is measured, not chased. */
  const measured = (station: Station) =>
    isRun || (isMixed && station.block === "endurance");

  /**
   * A standard weight still sitting in its box is offered again on the new
   * unit's rack (35 lb becomes 15 kg, not 15.9); anything else converts.
   */
  function reunitEntry(entry: Entry, index: number, side: Side, next: WeightUnit): Entry {
    const kg = entry.prefilled ? circuitStation(stations[index] ?? { name: "" })?.kg?.[side] : undefined;
    if (kg) return { ...entry, load: standardLoad(kg, next) };
    return { ...entry, load: reunitLoad(entry.load, unit, next, entry.savedKg) };
  }

  /** A side's weights, including each advanced set, in the unit being switched to. */
  function reunitSide(side: LiftSide, next: WeightUnit): LiftSide {
    return {
      ...side,
      kg: reunitLoad(side.kg, unit, next, side.savedKg),
      detail: side.detail.map((set) => ({
        ...set,
        kg: reunitLoad(set.kg, unit, next, set.savedKg),
      })),
    };
  }

  /** Every weight box follows the switch. */
  function changeUnit(next: WeightUnit) {
    if (next === unit) return;
    setLifts((current) =>
      current.map((lift) => ({
        ...lift,
        hippos: reunitSide(lift.hippos, next),
        gators: reunitSide(lift.gators, next),
      })),
    );
    setEntries((current) => ({
      hippos: current.hippos.map((e, i) => reunitEntry(e, i, "hippos", next)),
      gators: current.gators.map((e, i) => reunitEntry(e, i, "gators", next)),
    }));
    setUnit(next);
  }
  // During render rather than in an effect, so no frame shows a box in one
  // unit under a label in the other.
  if (unit !== weightUnit) changeUnit(weightUnit);

  /** Changing the category reshapes the session, so rebuild its stations. */
  function changeCategory(next: Workout["category"]) {
    setCategory(next);
    const fresh = stationsFor(next);
    setStations(fresh);
    setEntries(entriesForBoth(fresh, unit));
  }

  /** Sets the shape and a usual duration; everything stays editable after. */
  function applyPreset(preset: (typeof PRESETS)[number]) {
    changeCategory(preset.category);
    setElapsed((current) => {
      const next = { ...current };
      for (const side of columns) next[side] = presetElapsed(current[side], preset);
      return next;
    });
    setTitle((current) => presetTitle(current, preset));
  }

  function setEntry(side: Side, index: number, patch: Partial<Entry>) {
    setEntries((current) => ({
      ...current,
      [side]: current[side].map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry,
      ),
    }));
  }

  function setStation(index: number, patch: Partial<Station>) {
    setStations((current) =>
      current.map((station, i) => (i === index ? { ...station, ...patch } : station)),
    );
  }

  /** A run's boxes follow the unit. 5 km becomes 3.11 mi, not 5 mi. */
  function changeDistanceUnit(index: number, next: DistanceUnit) {
    const station = stations[index];
    if (!station || station.unit === next) return;
    const from = station.unit;
    const convert = (text: string) =>
      isDistanceUnit(from) ? convertedDistance(text, from, next) : text;
    setStation(index, { unit: next, target: convert(station.target) });
    if (!isDistanceUnit(from)) return;
    setEntries((current) => ({
      hippos: current.hippos.map((entry, i) =>
        i === index ? { ...entry, completed: convert(entry.completed) } : entry,
      ),
      gators: current.gators.map((entry, i) =>
        i === index ? { ...entry, completed: convert(entry.completed) } : entry,
      ),
    }));
  }

  function addStations(added: Station[]) {
    setStations((current) => [...current, ...added]);
    setEntries((current) => ({
      hippos: [...current.hippos, ...entriesFor(added, "hippos", unit)],
      gators: [...current.gators, ...entriesFor(added, "gators", unit)],
    }));
  }

  function addStation(block: Block = "metcon") {
    addStations([
      block === "endurance"
        ? { name: "Run", custom: "", unit: "m", target: "", block }
        : { name: "", custom: "", unit: "reps", target: "", block },
    ]);
  }

  function removeStation(index: number) {
    setStations((current) => current.filter((_, i) => i !== index));
    setEntries((current) => ({
      hippos: current.hippos.filter((_, i) => i !== index),
      gators: current.gators.filter((_, i) => i !== index),
    }));
  }

  function addLift() {
    setLifts((current) => [...current, blankLift()]);
  }

  function setLift(index: number, side: Side, patch: Partial<LiftSide>) {
    // Typing sets or reps makes them yours: another lift no longer moves them.
    const typed = "sets" in patch || "reps" in patch;
    setLifts((current) =>
      current.map((lift, i) =>
        // Editing the one-line boxes drops a breakdown, so Advanced rebuilds from them.
        i === index
          ? {
              ...lift,
              [side]: { ...lift[side], ...patch, detail: [], ...(typed ? { prefilled: false } : {}) },
            }
          : lift,
      ),
    );
  }

  /**
   * Choosing a lift fills its default sets and reps into empty boxes, or over
   * the last lift's defaults, so leaving them saves what they show. Numbers
   * you typed, or that the AI or a saved entry filled, stay as they are.
   */
  function chooseLift(index: number, name: string) {
    const fill = (entry: LiftSide): LiftSide => {
      if (name === "" || entry.advanced) return entry;
      const sets = entry.prefilled || entry.sets.trim() === "";
      const reps = entry.prefilled || entry.reps.trim() === "";
      if (!sets && !reps) return entry;
      return {
        ...entry,
        sets: sets ? String(DEFAULT_SETS) : entry.sets,
        reps: reps ? String(defaultReps(name)) : entry.reps,
        prefilled: sets && reps,
      };
    };
    setLifts((current) =>
      current.map((row, i) =>
        i === index ? { ...row, name, hippos: fill(row.hippos), gators: fill(row.gators) } : row,
      ),
    );
  }

  /** Copies an athlete's last time at a lift into the row, sets as they were. */
  function copyLast(index: number, side: Side, last: LastLift) {
    const { lift } = last;
    const detail = lift.detail ?? [];
    // A failed rep belongs to the session it happened in, so it is not copied.
    const alike = detail.every((set) => set.kg === detail[0].kg && set.reps === detail[0].reps);
    const entry: LiftSide = detail.length > 0 && !alike
      ? {
          kg: "", sets: "", reps: "", advanced: true,
          detail: detail.map((set) => ({ kg: loadBoxOf(set.kg, unit), reps: boxOf(set.reps), savedKg: set.kg })),
        }
      : {
          kg: loadBoxOf(lift.kg, unit), sets: boxOf(lift.sets), reps: boxOf(lift.reps),
          savedKg: lift.kg, advanced: false, detail: [],
        };
    setLifts((current) => current.map((row, i) => (i === index ? { ...row, [side]: entry } : row)));
  }

  /** Open one row per set, or fold the rows back into the one-line boxes. */
  function toggleAdvanced(index: number, side: Side) {
    setLifts((current) =>
      current.map((lift, i) => {
        if (i !== index) return lift;
        const entry = lift[side];
        if (!entry.advanced) {
          // Sets and reps the form filled in are a guess, not what you did, so
          // they open one set at your weight rather than three copies of the
          // guess. Sets and reps you typed open a row per set.
          const detail = entry.detail.length > 0
            ? entry.detail
            : Array.from({ length: entry.prefilled ? 1 : seedCount(entry.sets) }, () => ({
                kg: entry.kg,
                reps: entry.prefilled ? "" : entry.reps,
                ...(entry.savedKg !== undefined ? { savedKg: entry.savedKg } : {}),
              }));
          return { ...lift, [side]: { ...entry, advanced: true, detail } };
        }
        const touched = entry.detail.some((set) => set.kg.trim() !== "" || set.reps.trim() !== "");
        // Opened over the defaults and given nothing new: the defaults come back.
        const seedOnly = entry.prefilled && entry.detail.length === 1 &&
          entry.detail[0].kg === entry.kg && entry.detail[0].reps.trim() === "";
        if (!touched || seedOnly) return { ...lift, [side]: { ...entry, advanced: false, detail: [] } };
        const parsed = entry.detail.map((set) => ({
          kg: parseLoad(set.kg, unit, set.savedKg),
          reps: set.reps.trim() === "" ? 0 : Math.round(num(set.reps)),
          text: set,
        }));
        // A half-filled breakdown stays open, so closing it cannot drop sets or
        // guess reps, the same as the one-line boxes.
        if (!parsed.every((set) => set.kg !== null && set.reps >= 1)) return lift;
        const detail = parsed.map((set) => ({ kg: set.kg!, reps: set.reps }));
        const same = detail.every((set) => set.kg === detail[0].kg && set.reps === detail[0].reps);
        if (same) {
          return {
            ...lift,
            [side]: {
              ...entry,
              advanced: false,
              kg: entry.detail[0].kg,
              sets: String(detail.length),
              reps: String(detail[0].reps),
              savedKg: entry.detail[0].savedKg,
              detail: [],
              prefilled: false,
            },
          };
        }
        const top = liftTop(detail);
        const match = parsed.find((set) => set.kg === top.kg && set.reps === top.reps)!;
        return {
          ...lift,
          [side]: {
            ...entry,
            advanced: false,
            kg: match.text.kg,
            sets: String(top.sets),
            reps: String(top.reps),
            savedKg: match.text.savedKg,
            detail: [],
            prefilled: false,
          },
        };
      }),
    );
  }

  function setDetail(index: number, side: Side, setIndex: number, patch: Partial<SetDraft>) {
    setLifts((current) =>
      current.map((lift, i) => {
        if (i !== index) return lift;
        const detail = lift[side].detail.map((set, n) => (n === setIndex ? { ...set, ...patch } : set));
        return { ...lift, [side]: { ...lift[side], detail } };
      }),
    );
  }

  function addSet(index: number, side: Side) {
    setLifts((current) =>
      current.map((lift, i) => {
        if (i !== index || lift[side].detail.length >= 50) return lift;
        const last = lift[side].detail[lift[side].detail.length - 1] ?? blankSet();
        // A new set copies the load, not the miss. The miss belongs to the set it happened on.
        const added: SetDraft = {
          kg: last.kg,
          reps: last.reps,
          ...(last.savedKg !== undefined ? { savedKg: last.savedKg } : {}),
        };
        return { ...lift, [side]: { ...lift[side], detail: [...lift[side].detail, added] } };
      }),
    );
  }

  function removeSet(index: number, side: Side, setIndex: number) {
    setLifts((current) =>
      current.map((lift, i) => {
        if (i !== index) return lift;
        const detail = lift[side].detail.filter((_, n) => n !== setIndex);
        return { ...lift, [side]: { ...lift[side], detail: detail.length > 0 ? detail : [blankSet()] } };
      }),
    );
  }

  /**
   * Elapsed time is optional: a part-finished MetCon has a total anyway, which
   * is the time spent at the stations. Typing one still wins, because only you
   * know about the rest between them.
   */
  function totalFor(side: Side) {
    return sessionSeconds(elapsed[side], segmentsFor(side));
  }

  /** A column counts as used once anything at all is typed into it. */
  function used(side: Side) {
    if (elapsed[side].trim() !== "") return true;
    if (kcal[side].trim() !== "") return true;
    if (
      entries[side].some(
        // A standard weight the form filled in is not something you did.
        (e) =>
          e.completed.trim() !== "" ||
          e.time.trim() !== "" ||
          (!e.prefilled && e.load.trim() !== ""),
      )
    )
      return true;
    return lifts.some((lift) => liftLogged(lift, side));
  }

  /**
   * Whether a lift is on this athlete's session: anything typed into it, a
   * blank box reading as 0, so a lift with no weight is unweighted. Defaults
   * the form filled in are not something you did when logging both of you,
   * since the other one may not have done the lift; logging one, a lift
   * chosen and left as its boxes show is saved as they show.
   */
  function liftLogged(lift: LiftRow, side: Side) {
    if (exerciseName(lift.name, lift.custom) === "") return false;
    const entry = lift[side];
    if (entry.advanced)
      return entry.detail.some((set) => set.kg.trim() !== "" || set.reps.trim() !== "");
    const counts = entry.sets.trim() !== "" || entry.reps.trim() !== "";
    return entry.kg.trim() !== "" || (counts && (!entry.prefilled || columns.length === 1));
  }

  function segmentsFor(side: Side): Segment[] {
    if (!usesStations) return [];
    return stations.flatMap((station, index) => {
      const name = exerciseName(station.name, station.custom);
      if (name === "") return [];
      const entry = entries[side][index];
      const completed = num(entry.completed);
      const loaded = loadable(category, station);
      const kept = num(station.target);
      // Only the circuit's stations come with a target. A run is measured, and
      // any other station is the work done at it, unless it was saved short of
      // a target before the box went, which an edit keeps.
      const target = station.fixed
        ? kept
        : measured(station)
          ? completed
          : Math.max(completed, kept > 0 ? kept : 0);
      // With nothing to aim at, a station left blank is one this athlete did
      // not do. In pairs it is often the other one's, so it is not asked for.
      const blank = entry.completed.trim() === "" && entry.time.trim() === "" &&
        !(loaded && !entry.prefilled && entry.load.trim() !== "");
      if (!station.fixed && !measured(station) && target === 0 && blank) return [];
      // A standard weight left in the box of a station never reached was
      // not carried, so it is not recorded; one you typed always is.
      const offered = entry.prefilled && completed === 0;
      const kg = loaded && !offered ? parseLoad(entry.load, unit, entry.savedKg) : null;
      const segment: Segment = {
        name,
        unit: station.unit,
        completed,
        target,
        seconds: seconds(entry.time),
        block: station.block,
      };
      if (kg !== null) segment.kg = kg;
      if (isMixed && !station.fixed && station.block === "metcon" && asPrescribed(segment)) segment.standalone = true;
      return [segment];
    });
  }

  function liftsFor(side: Side) {
    return lifts.flatMap((lift) => {
      if (!liftLogged(lift, side)) return [];
      const name = exerciseName(lift.name, lift.custom);
      const entry = lift[side];
      if (entry.advanced) {
        // Entered in your unit, stored in kilograms. Validated before this runs.
        // A blank weight is unweighted and blank reps are none recorded; a set
        // with both blank is not one you did.
        const detail = entry.detail.filter((set) => set.kg.trim() !== "" || set.reps.trim() !== "").map((set) => {
          const row: { kg: number; reps: number; failed?: true } = {
            kg: parseLoad(set.kg, unit, set.savedKg) ?? 0,
            reps: Math.round(num(set.reps) || 0),
          };
          if (set.failed) row.failed = true;
          return row;
        });
        // Identical completed sets stay one line. A failed final rep has to stay on its set.
        const same = detail.every((set) => set.kg === detail[0].kg && set.reps === detail[0].reps && !set.failed);
        if (same) return [{ name, kg: detail[0].kg, sets: detail.length, reps: detail[0].reps }];
        return [{ name, ...liftTop(detail), detail }];
      }
      // A blank weight is unweighted, and blank sets or reps are none recorded.
      return [{
        name,
        kg: parseLoad(entry.kg, unit, entry.savedKg) ?? 0,
        sets: Math.round(num(entry.sets) || 0),
        reps: Math.round(num(entry.reps) || 0),
      }];
    });
  }


  function validateSide(side: Side) {
    const who = ATHLETES[side].name;
    const typed = elapsed[side].trim() !== "";
    const total = totalFor(side);
    const segments = segmentsFor(side);

    if (typed && (!Number.isFinite(total) || total <= 0)) {
      // Say which box, and put the cursor in it: the message alone is not enough.
      setInvalidSide(side);
      elapsedRefs.current[side]?.focus();
      elapsedRefs.current[side]?.scrollIntoView({ block: "center" });
      return `${who}: write the elapsed time as mm:ss, or leave it empty.`;
    }
    if (total > 86400) return `${who}: that elapsed time is too long.`;

    const burned = kcal[side].trim();
    if (burned !== "" && !(Number(burned) >= 1 && Number(burned) <= 20000))
      return `${who}: write the calories burned as a number, or leave it empty.`;

    for (const [index, station] of stations.entries()) {
      const name = exerciseName(station.name, station.custom);
      const typed = entries[side][index]?.load.trim() ?? "";
      if (name && loadable(category, station) && typed !== "" && !parseLoad(typed, unit))
        return `${who} · ${name}: write the load in ${unit}, or leave it empty.`;
    }

    for (const segment of segments) {
      const where = `${who} · ${segment.name}`;
      if (!Number.isFinite(segment.seconds))
        return `${where}: write the time as mm:ss.`;
      // Never one of the circuit's stations, which always have a target: a run
      // with no distance, or another station given a time or load but no work.
      if (!(segment.target > 0))
        return isRun || (isMixed && segment.block === "endurance")
          ? `${where}: add the distance covered.`
          : `${where}: add the work completed.`;
      if (segment.completed > segment.target)
        return `${where}: completed work is above the target.`;
      if (segment.completed === 0 && segment.seconds > 0)
        return `${where}: a time needs completed work with it.`;
      // The reverse is allowed: reps you did not time are still reps you did.
      // The projection needs the pace and quietly withholds itself without it.
    }
    if (segments.reduce((n, s) => n + s.seconds, 0) > total + 1)
      return `${who}: the station times add up to more than the elapsed time.`;

    // A blank box reads as 0: no weight is unweighted, and no sets or reps
    // are none recorded. Only what is typed and does not read is refused.
    for (const lift of lifts) {
      const entry = lift[side];
      const liftName = exerciseName(lift.name, lift.custom);
      if (entry.advanced) {
        const touched = entry.detail.some((set) => set.kg.trim() !== "" || set.reps.trim() !== "");
        if (!touched) continue;
        if (liftName === "") return `${who}: choose or name the exercise.`;
        for (const [index, set] of entry.detail.entries()) {
          const where = `${who} · ${liftName}, set ${index + 1}`;
          if (set.kg.trim() !== "" && parseLoad(set.kg, unit, set.savedKg) === null)
            return `${where}: write the load in ${unit}, or leave it empty.`;
          if (!(num(set.reps) >= 0))
            return `${where}: write the reps as a number, or leave them empty.`;
        }
        continue;
      }
      const typed = [entry.kg, entry.sets, entry.reps].some((value) => value.trim() !== "");
      if (!typed || (liftName !== "" && !liftLogged(lift, side))) continue;
      if (liftName === "") return `${who}: choose or name the exercise.`;
      if (entry.kg.trim() !== "" && parseLoad(entry.kg, unit, entry.savedKg) === null)
        return `${who} · ${liftName}: write the load in ${unit}, or leave it empty.`;
      if (!(num(entry.sets) >= 0))
        return `${who} · ${liftName}: write the sets as a number, or leave them empty.`;
      if (!(num(entry.reps) >= 0))
        return `${who} · ${liftName}: write the reps as a number, or leave them empty.`;
    }
    return "";
  }

  /**
   * The numbers stay with the session when an edit names the other person.
   * Leaving them on the old side would open a blank column.
   */
  function relocate(from: Side, to: Side) {
    if (from === to) return;
    setElapsed((current) => ({ hippos: "", gators: "", [to]: current[from] }));
    setKcal((current) => ({ hippos: "", gators: "", [to]: current[from] }));
    setAiBurn((current) => ({ hippos: null, gators: null, [to]: current[from] }));
    setEntries((current) => {
      const moved = current[from].map((entry) => ({ ...entry }));
      const empty = () => current[from].map(() => blankEntry());
      return {
        hippos: to === "hippos" ? moved : empty(),
        gators: to === "gators" ? moved : empty(),
      };
    });
    setLifts((current) =>
      current.map((lift) => ({
        ...lift,
        hippos: to === "hippos" ? { ...lift[from] } : blankLiftSide(),
        gators: to === "gators" ? { ...lift[from] } : blankLiftSide(),
      })),
    );
    setCapHit((current) => ({ hippos: false, gators: false, [to]: current[from] }));
  }

  function chooseFormat(next: Format) {
    setInvalidSide(null);
    if (!editing || !editSide) {
      onLoggingFor(next === "pairs" ? "both" : next);
      return;
    }
    if (next === "pairs") {
      setRecordContext("pairs");
      return;
    }
    relocate(recordSide, next);
    setRecordSide(next);
    setRecordContext("solo");
  }

  /** The record this athlete's column saves as. Validated before it is saved. */
  function recordFor(side: Side, goalSeconds: number | null): Workout {
    return {
      ...(hasMetcon && capHit[side] ? { capHit: true } : {}),
      ...(kcal[side].trim() !== ""
        ? { kcal: Math.round(num(kcal[side])), ...(aiBurn[side] !== null ? { kcalSource: "ai" as const } : {}) }
        : {}),
      id: editing ? editing.id : draftIds[side],
      kind: "workout",
      athlete: editing ? athleteForEdit : side,
      day,
      ...(time ? { time } : {}),
      title: title.trim() || dateTitle(day),
      category,
      customCategory: category === "Other" ? customCategory.trim() : "",
      seconds: totalFor(side),
      notes: notes.trim(),
      segments: segmentsFor(side),
      fatigue,
      transition: num(transition),
      goal: goalSeconds,
      context,
      lifts: liftsFor(side),
    };
  }

  function announceRedoneBurns(result: RedoneBurns) {
    const notice = redoneBurnNotice(result, (side) => ATHLETES[side].name);
    if (!notice) return;
    if (result.failed) toast.warning(notice.title, { description: notice.description });
    else toast(notice.title, { description: notice.description });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (drafting || listening) return;
    setInvalidSide(null);
    const active = columns.filter(used);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setError("Pick a valid date.");
    if (time !== "" && !isClockTime(time))
      return setError("Write the time of day as HH:MM, or leave it empty.");
    if (active.length === 0)
      return setError("Fill in at least one athlete before saving.");

    // A goal typed before switching to a type without the box is out of
    // sight, so it neither blocks the save nor lands on the session. A session
    // saved with a goal before its type lost the box keeps it through an edit.
    const goalSeconds = !takesGoal
      ? (editing && !categoryShape(editing.category).takesGoal ? editing.goal : null)
      : goal.trim() === "" ? null : parseTime(goal);
    if (goalSeconds !== null && (!Number.isFinite(goalSeconds) || goalSeconds <= 0))
      return setError("Write the goal time as mm:ss, or leave it empty.");

    for (const side of active) {
      const problem = validateSide(side);
      if (problem) return setError(problem);
    }
    setError("");

    const records = active.map((side) => recordFor(side, goalSeconds));

    setSaving(true);
    try {
      // AI's burn is for the workout it was given. Edited since, it is worked
      // out again before this saves, or dropped for the MET estimate.
      const burns = await redoStaleBurns(
        active.map((side, index) => ({ side, workout: records[index] })),
        aiBurn,
        async (stale) => {
          setRedoingBurn(true);
          try {
            return await api<BurnAnswer>("/api/workout-burn", {
              method: "POST",
              body: JSON.stringify(burnRequest(stale, description, bodyweights, day)),
            });
          } finally {
            setRedoingBurn(false);
          }
        },
      );
      await onSave(burns.workouts);
      announceRedoneBurns(burns);
      // Saved: the draft has done its job.
      finish(true);
      setDraftIds({ hippos: newId(), gators: newId() });
      const fresh = stationsFor(category);
      setTitle("");
      setElapsed({ hippos: "", gators: "" });
      setKcal({ hippos: "", gators: "" });
      setAiBurn({ hippos: null, gators: null });
      setStations(fresh);
      setEntries(entriesForBoth(fresh, unit));
      setLifts([blankLift()]);
      setCapHit({ hippos: false, gators: false });
      setGoal("");
      setNotes("");
      setDescription("");
      setDraftNotice("");
    } finally {
      setSaving(false);
    }
  }

  // The first render to show the workout AI filled takes what its burn was
  // worked out for, so an edit after it can be told apart on save.
  if (aiBurn.hippos === "" || aiBurn.gators === "") {
    setAiBurn({
      hippos: aiBurn.hippos === "" ? burnBasis(recordFor("hippos", null)) : aiBurn.hippos,
      gators: aiBurn.gators === "" ? burnBasis(recordFor("gators", null)) : aiBurn.gators,
    });
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4 pb-4">
      {editing ? (
        <div
          {...athleteOutline(outline, "muted")}
          className="flex items-center justify-between gap-3 rounded-2xl border bg-muted/50 p-3"
        >
          <p className="text-xs">
            Editing{" "}
            <span className="font-medium">{ATHLETES[athleteForEdit].name}</span>
            {" · "}
            {day}
            {resumed ? <span className="text-muted-foreground"> · unsaved changes restored</span> : null}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              finish(true);
              onCancelEdit?.();
            }}
          >
            Cancel
          </Button>
        </div>
      ) : dirty || resumed ? (
        <div className="flex flex-wrap items-center justify-end gap-2 rounded-2xl border bg-muted/50 p-3">
          <div className="flex gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                finish(false);
                onStartNew?.();
              }}
            >
              New session
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                finish(true);
                onStartNew?.();
              }}
            >
              Discard draft
            </Button>
          </div>
        </div>
      ) : null}
      <Panel outline={outline} title="Describe your workout">
        <Field label="Workout description">
          <Textarea value={description} maxLength={4000} rows={4} disabled={drafting || listening || saving}
            placeholder="Hippos: deadlift 3 x 5 at 185 lb, back squat 1 x 2 at 135 lb. Gators: deadlift 3 x 5 at 95 lb."
            onChange={event => setDescription(event.target.value)} />
        </Field>
        <div className="flex flex-wrap items-start gap-2">
          <Button type="button" size="sm" disabled={!canFill}
            onClick={() => void fillWorkout()}>
            <Sparkles /> {drafting ? "Filling workout…" : "Fill workout with AI"}
          </Button>
          <WorkoutDictation active={active} value={description} onChange={setDescription} disabled={drafting || saving}
            listening={listening} onListening={setListening} />
        </div>
        {!grokReady ? (
          <p className="text-xs text-muted-foreground">
            <SetupLink field={setupField.estimator}>Connect the estimator in Setup</SetupLink> to fill workouts with AI.
          </p>
        ) : null}
        {drafting ? <p role="status" className="text-xs text-muted-foreground">AI is reading your workout. This can take about a minute.</p> : null}
        {draftNotice ? <p role="status" className="text-xs text-muted-foreground">{draftNotice}</p> : null}
        {draftError ? <p role="alert" className="text-sm text-destructive">{draftError}</p> : null}
      </Panel>
      <fieldset disabled={drafting || listening || saving} className="min-w-0 space-y-4">
      <section {...athleteOutline(outline)} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <DayButtons today={today} day={day} onChange={setDay} time={time} onTimeChange={setTime} />
        <FormatButtons value={format} onChange={chooseFormat} />
        <Field label="Session">
          <Input
            value={title}
            maxLength={120}
            placeholder={dateTitle(day)}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <div>
          <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Quick start
          </Label>
          <div
            role="group"
            aria-label="Session presets"
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${PRESETS.length}, minmax(0, 1fr))` }}
          >
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                aria-pressed={category === preset.category}
                className="rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors aria-pressed:bg-accent aria-pressed:font-semibold"
              >
                {preset.label}{" "}
                <span className="font-normal text-muted-foreground">
                  {preset.minutes}m
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <NativeSelect
              value={category}
              onChange={(event) =>
                changeCategory(event.target.value as Workout["category"])
              }
            >
              {(category === "YTW" ? SAVED_CATEGORIES : CATEGORIES).map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {takesGoal ? (
            <Field label="Goal time">
              <Input
                value={goal}
                inputMode="numeric"
                placeholder="mm:ss"
                onChange={(event) => setGoal(typedClock(event.target.value))}
              />
            </Field>
          ) : null}
        </div>
        {category === "Other" ? (
          <Field label="What was it?">
            <Input
              value={customCategory}
              maxLength={60}
              placeholder="Hiking, yoga, climbing…"
              onChange={(event) => setCustomCategory(event.target.value)}
            />
          </Field>
        ) : null}
      </section>

      <Panel outline={outline} title="Elapsed time">
        <div className={`grid gap-2.5 ${columns.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {columns.map((side) => (
            <Column key={side} side={side}>
              <Input
                ref={(element) => {
                  elapsedRefs.current[side] = element;
                }}
                value={elapsed[side]}
                // The number pad has no colon, so the box puts it in: 2530 is 25:30.
                inputMode="numeric"
                placeholder="mm:ss"
                aria-invalid={invalidSide === side}
                aria-label={`${ATHLETES[side].name} elapsed time`}
                onChange={(event) =>
                  setElapsed((current) => ({
                    ...current,
                    [side]: typedClock(event.target.value),
                  }))
                }
              />
            </Column>
          ))}
        </div>
      </Panel>

      {/* Typed from a watch or a machine, or filled by AI. Left empty, the burn is estimated. */}
      <Panel outline={outline} title="Calories burned">
        <div className={`grid gap-2.5 ${columns.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {columns.map((side) => (
            <Column key={side} side={side}>
              <Input
                value={kcal[side]}
                inputMode="numeric"
                placeholder="kcal"
                aria-label={`${ATHLETES[side].name} calories burned`}
                onChange={(event) => {
                  setKcal((current) => ({ ...current, [side]: event.target.value }));
                  // Typed over, the figure is yours: never worked out again.
                  setAiBurn((current) => ({ ...current, [side]: null }));
                }}
              />
            </Column>
          ))}
        </div>
      </Panel>

      {usesStations ? (
        <Panel
          outline={outline}
          title={isRun ? "Run" : isMixed ? "MetCon and endurance" : "Stations"}
          action={
            isMixed ? (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addStations(metconStations())}
                >
                  Complete ATHX circuit
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => addStation("metcon")}>
                  <Plus /> Station
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addStation("endurance")}
                >
                  <Plus /> Endurance
                </Button>
              </div>
            ) : usesCustomStations ? (
              <Button type="button" variant="outline" size="sm" onClick={() => addStation()}>
                <Plus /> Station
              </Button>
            ) : null
          }
        >
          {stations.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No stations yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {stations.map((station, index) => (
                <li key={index} className="rounded-xl border bg-background p-3">
                  {station.fixed ? (
                    <div className="mb-2.5 flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium">
                          {index + 1}. {station.name}
                        </p>
                        {/* The circuit's reps are fixed and known, so only its loads and notes are shown. */}
                        {(() => {
                          const circuit = circuitStation(station);
                          const text = circuit ? metconLoadText(circuit, unit) : "";
                          return text ? (
                            <p className="text-[11px] text-muted-foreground">{text}</p>
                          ) : null;
                        })()}
                      </div>
                      {isMixed ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove station ${index + 1}`}
                          onClick={() => removeStation(index)}
                        >
                          <X />
                        </Button>
                      ) : null}
                    </div>
                  ) : isRun ? (
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">Distance and time</p>
                      <DistanceUnits
                        unit={station.unit}
                        onChange={(next) => changeDistanceUnit(index, next)}
                      />
                    </div>
                  ) : (
                    <div className="mb-2.5 space-y-2">
                      <ExercisePicker
                        label="Station"
                        choice={station.name}
                        custom={station.custom}
                        groups={stationGroups(station.block)}
                        // A MetCon station starts at the chosen station's unit,
                        // calories for a row. Endurance work keeps its own.
                        onChoice={(value) =>
                          setStation(
                            index,
                            station.block === "metcon"
                              ? { name: value, unit: stationUnit(value) }
                              : { name: value },
                          )
                        }
                        onCustom={(value) => setStation(index, { custom: value })}
                      />
                      <div className="flex items-end gap-2">
                        {isMixed ? (
                          <Field label="Part" className="w-28">
                            <NativeSelect
                              size="sm"
                              value={station.block}
                              onChange={(event) => {
                                const block = event.target.value as Block;
                                // The name goes with it, onto the new part's list.
                                const { name, custom } = fitPicker({ ...station, block });
                                if (block === "endurance" && !isDistanceUnit(station.unit)) {
                                  setStation(index, { block, name, custom, unit: "m" });
                                  return;
                                }
                                if (block === "metcon" && isDistanceUnit(station.unit) && station.unit !== "m")
                                  changeDistanceUnit(index, "m");
                                setStation(index, { block, name, custom });
                              }}
                            >
                              <NativeSelectOption value="metcon">MetCon</NativeSelectOption>
                              <NativeSelectOption value="endurance">Endurance</NativeSelectOption>
                            </NativeSelect>
                          </Field>
                        ) : null}
                        {measured(station) ? (
                          <div className="flex-1">
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                              Distance
                            </Label>
                            <DistanceUnits
                              unit={station.unit}
                              onChange={(next) => changeDistanceUnit(index, next)}
                            />
                          </div>
                        ) : (
                        <Field label="Unit" className="flex-1">
                          <NativeSelect
                            size="sm"
                            value={station.unit}
                            onChange={(event) =>
                              setStation(index, {
                                unit: event.target.value as Segment["unit"],
                              })
                            }
                          >
                            {UNITS.map((unit) => (
                              <NativeSelectOption key={unit} value={unit}>
                                {unit}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        </Field>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove station ${index + 1}`}
                          onClick={() => removeStation(index)}
                        >
                          <X />
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className={`grid gap-2.5 ${columns.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                    {columns.map((side) => (
                      <Column key={side} side={side}>
                        <Field
                          label={
                            isRun
                              ? `Distance (${station.unit})`
                              : measured(station)
                                ? `Covered (${station.unit})`
                                : `Done (${station.unit})`
                          }
                        >
                          <Input
                            value={entries[side][index]?.completed ?? ""}
                            inputMode="decimal"
                            className="h-8"
                            onChange={(event) =>
                              setEntry(side, index, {
                                completed: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field label="Time" hint="mm:ss">
                          <Input
                            value={entries[side][index]?.time ?? ""}
                            inputMode="numeric"
                            placeholder="mm:ss"
                            className="h-8"
                            onChange={(event) =>
                              setEntry(side, index, { time: typedClock(event.target.value) })
                            }
                          />
                        </Field>
                        {loadable(category, station) ? (
                          <Field label={`Load (${unit})`}>
                            <Input
                              value={entries[side][index]?.load ?? ""}
                              inputMode="decimal"
                              className="h-8"
                              aria-label={`${ATHLETES[side].name} ${exerciseName(station.name, station.custom) || `station ${index + 1}`} load`}
                              placeholder={(() => {
                                const kg = circuitStation(station)?.kg?.[side];
                                return kg ? displayLoad(kg, unit) : "";
                              })()}
                              onChange={(event) =>
                                setEntry(side, index, {
                                  load: event.target.value,
                                  prefilled: false,
                                })
                              }
                            />
                          </Field>
                        ) : null}
                      </Column>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {hasMetcon ? (
            <div className={`grid gap-2.5 ${columns.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
              {columns.map((side) => (
                <label
                  key={side}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs"
                  style={{ borderColor: `${ATHLETES[side].color}44` }}
                >
                  <input
                    type="checkbox"
                    checked={capHit[side]}
                    onChange={(event) =>
                      setCapHit((current) => ({ ...current, [side]: event.target.checked }))
                    }
                  />
                  {ATHLETES[side].name}: stopped at the time cap
                </label>
              ))}
            </div>
          ) : null}
        </Panel>
      ) : null}

      {usesLifts ? (
        <Panel
          outline={outline}
          title="Lifts"
          action={
            <Button type="button" variant="outline" size="sm" onClick={addLift}>
              <Plus /> Lift
            </Button>
          }
        >
          <ul className="space-y-3">
            {lifts.map((lift, index) => (
              <li key={index} className="rounded-xl border bg-background p-3">
                <div className="mb-2.5 flex items-end gap-2">
                  <div className="flex-1">
                    <ExercisePicker
                      label="Lift"
                      groups={LIFTS}
                      choice={lift.name}
                      custom={lift.custom}
                      onChoice={(value) => chooseLift(index, value)}
                      onCustom={(value) =>
                        setLifts((current) =>
                          current.map((row, i) =>
                            i === index ? { ...row, custom: value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                  {lifts.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove lift ${index + 1}`}
                      onClick={() =>
                        setLifts((current) => current.filter((_, i) => i !== index))
                      }
                    >
                      <X />
                    </Button>
                  ) : null}
                </div>
                <div className={`grid gap-2.5 ${columns.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                  {columns.map((side) => {
                    const name = exerciseName(lift.name, lift.custom);
                    const last = lastLift(workouts, side, name, { onOrBefore: day, exclude: editing?.id });
                    return (
                    <LiftSets
                      key={side}
                      side={side}
                      entry={lift[side]}
                      unit={unit}
                      liftName={name}
                      last={last}
                      lastDay={last ? formatDay(last.day, today) : ""}
                      onUseLast={() => last && copyLast(index, side, last)}
                      onToggle={() => toggleAdvanced(index, side)}
                      onSimple={(patch) => setLift(index, side, patch)}
                      onSet={(setIndex, patch) => setDetail(index, side, setIndex, patch)}
                      onAdd={() => addSet(index, side)}
                      onRemove={(setIndex) => removeSet(index, side, setIndex)}
                    />
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          {/* Mid-workout, the last lift is where you are, not the top of the list. */}
          <Button type="button" variant="outline" size="sm" onClick={addLift}>
            <Plus /> Lift
          </Button>
        </Panel>
      ) : null}


      <section {...athleteOutline(outline)} className="rounded-2xl border bg-card p-4 sm:p-5">
        <Field label="Notes">
          <Textarea
            value={notes}
            maxLength={2000}
            rows={3}
            placeholder="How it felt, what to change next time"
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
      </section>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {/* Sticks above the bottom bar, as Setup's does, so saving is never a
          long scroll away on a form this long. */}
      <div className="sticky bottom-[calc(var(--nav-height)+0.75rem)] z-10">
        <Button type="submit" size="lg" className="w-full shadow-lg" disabled={saving}>
          {redoingBurn ? "Working out the burn…" : saving ? "Saving…" : editing ? "Update session" : "Save session"}
        </Button>
      </div>
      </fieldset>
    </form>
  );
}
