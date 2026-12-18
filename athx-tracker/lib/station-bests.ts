import { METCON, type RecordItem } from "./domain.ts";
import { RACE_ATHLETES, listedName, raceLoad, type RaceAthlete } from "./race.ts";

/**
 * The quickest each of you has done each MetCon X station, which the running
 * order on Today shows under it, and the day it was first done that quick.
 */
export type StationBest = { seconds: number; day: string };
/** By station, in METCON's spelling. A station never done whole is absent. */
export type StationBests = Record<RaceAthlete, Partial<Record<string, StationBest>>>;

/** Quicker, or as quick and done first. */
function better(attempt: StationBest, held: StationBest | undefined) {
  return !held || attempt.seconds < held.seconds || (attempt.seconds === held.seconds && attempt.day < held.day);
}

/**
 * A best is the station's whole race work, no more and no less, in its own
 * unit (40 cal, 30 reps, 60 m), with a time. A station done in part, as one
 * of you does in pairs when the other takes the rest, is not the same work,
 * so it is not one. It is done at race weight or heavier, as raceLoad reads
 * race weight, so 15 lb is Hippos' 7.5 kg; one with no load recorded is taken
 * as it stands, as the race-day estimate takes it. Any session counts, solo
 * or pairs, MetCon or Mixed, on or before today: a session dated ahead has
 * not happened yet. A Together session counts for neither of you, since a
 * time is a number and it cannot say whose. The opening and closing rows are
 * each their own: the first is fresh and the last comes after the circuit.
 */
export function stationBests(records: readonly RecordItem[], today: string): StationBests {
  const bests: StationBests = { hippos: {}, gators: {} };
  for (const record of records) {
    if (record.kind !== "workout" || record.athlete === "team" || record.day > today) continue;
    const athlete = record.athlete;
    for (const segment of record.segments) {
      if (!(segment.seconds > 0)) continue;
      const name = listedName(segment.name);
      const station = METCON.find((item) => item.name === name);
      if (!station || segment.unit !== station.unit || segment.completed !== station.target) continue;
      const prescribed = station.kg?.[athlete];
      // Stored loads are rounded to a hundredth of a kilogram.
      if (prescribed && segment.kg !== undefined && segment.kg < raceLoad(prescribed) - 0.01) continue;
      const attempt = { seconds: segment.seconds, day: record.day };
      if (better(attempt, bests[athlete][station.name])) bests[athlete][station.name] = attempt;
    }
  }
  return bests;
}

/**
 * The phone's bests against the whole journal's, split at heldFrom the way
 * seenTable splits the last time. Every day after heldFrom is on the phone
 * whole, so there the phone's answer stands, and a best the server still
 * names there was deleted here and not sent yet. Up to heldFrom, the quicker
 * of the two. With the whole journal on the phone, heldFrom is null and the
 * phone answers alone; without the server's answer, the phone's is all there is.
 */
export function stationBestTable(
  phone: StationBests,
  journal: StationBests | undefined,
  heldFrom: string | null,
): StationBests {
  if (heldFrom === null || !journal) return phone;
  const table: StationBests = { hippos: {}, gators: {} };
  for (const athlete of RACE_ATHLETES) {
    for (const { name } of METCON) {
      let best = phone[athlete][name];
      const there = journal[athlete]?.[name];
      if (there && there.day <= heldFrom && better(there, best)) best = there;
      if (best) table[athlete][name] = best;
    }
  }
  return table;
}
