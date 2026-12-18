import { bodyweightHistory } from "./bodyweight.ts";
import { DEFAULT_SETTINGS, type RecordItem, type Settings } from "./domain.ts";
import { strengthPlacing, type StrengthPlacing } from "./field.ts";
import { athleteFuel, teamSessions, type AthleteFuel } from "./fuel.ts";
import {
  liftProgress,
  strengthProgress,
  togetherLiftSessions,
  type LiftProgress,
  type StrengthProgress,
} from "./progress.ts";
import { proteinWeeks, type ProteinWeek } from "./protein-week.ts";
import { raceEstimate, raceStart } from "./race.ts";
import { lastDone, weekDays, type LastDone, type WeekDays } from "./running-order.ts";
import { stationBests, type StationBests } from "./station-bests.ts";

/**
 * The figures that need the whole journal: the race-day estimate, Progress,
 * and Fuel over the whole journal. A phone holds only the recent slice, so
 * the server works these out over everything and sends the results, which
 * are a few kilobytes however deep the journal gets. They are the same
 * functions the phone runs, so with the whole journal in hand the phone
 * works them out itself, and the two agree.
 */
export type JournalSummary = {
  /** The day they were worked out for, which is the phone's day when it asked. */
  today: string;
  race: ReturnType<typeof raceEstimate>;
  /** Each zone's first estimate, which Progress on Today measures from. */
  raceStart: ReturnType<typeof raceStart>;
  placing: StrengthPlacing;
  lifts: Record<"hippos" | "gators", LiftProgress[]>;
  /** The race's Strength windows, which Progress totals. */
  strength: Record<"hippos" | "gators", StrengthProgress>;
  togetherLifts: number;
  overall: Record<"hippos" | "gators", AthleteFuel>;
  togetherOverall: number;
  /** Protein against the target, a Monday week at a time. Older summaries omit it. */
  protein?: Record<"hippos" | "gators", ProteinWeek[]>;
  /**
   * The day each of you last did each race workout, which the running order
   * on Today shows beside what each asks. Older summaries omit it.
   */
  lastDone?: LastDone;
  /**
   * The days in the last 7 each of you did each race workout, which the
   * running order counts against twice a week. Older summaries omit it.
   */
  weekDays?: WeekDays;
  /**
   * The quickest each of you has done each MetCon X station, which the
   * running order shows under it. Older summaries omit it.
   */
  stationBests?: StationBests;
};

export function journalSummary(
  records: RecordItem[],
  stored: Settings | undefined,
  today: string,
): JournalSummary {
  const settings = stored ?? DEFAULT_SETTINGS;
  const targets = settings.liftTargets ?? DEFAULT_SETTINGS.liftTargets;
  const history = bodyweightHistory(records, settings.bodyweight);
  return {
    today,
    race: raceEstimate(records),
    raceStart: raceStart(records),
    placing: strengthPlacing(records),
    lifts: {
      hippos: liftProgress(records, "hippos", targets.hippos, today),
      gators: liftProgress(records, "gators", targets.gators, today),
    },
    strength: {
      hippos: strengthProgress(records, "hippos"),
      gators: strengthProgress(records, "gators"),
    },
    togetherLifts: togetherLiftSessions(records),
    overall: {
      hippos: athleteFuel(records, "hippos", "overall", today, settings, history),
      gators: athleteFuel(records, "gators", "overall", today, settings, history),
    },
    togetherOverall: teamSessions(records, "overall", today),
    protein: {
      hippos: proteinWeeks(records, settings, "hippos", today),
      gators: proteinWeeks(records, settings, "gators", today),
    },
    lastDone: lastDone(records, today),
    weekDays: weekDays(records, today),
    stationBests: stationBests(records, today),
  };
}
