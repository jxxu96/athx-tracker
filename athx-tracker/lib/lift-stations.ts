import { METCON } from "./domain.ts";
import type { WorkoutDraft } from "./workout-draft.ts";

type DraftLift = WorkoutDraft["lifts"][number];
type DraftStation = WorkoutDraft["stations"][number];

/**
 * A described workout once its names are the list's. fromLift marks a station
 * that was described as a lift: it is work of its own, with no target.
 */
export type AlignedDraft = Omit<WorkoutDraft, "stations"> & {
  stations: (DraftStation & { fromLift?: true })[];
};

/** The circuit's stations counted in reps, which are the ones sets can add up to. */
const REP_STATIONS = new Map(
  METCON.filter((station) => station.unit === "reps").map((station) => [station.name, station.target]),
);

type Work = { kg: number | null; completed: number | null };

/** One athlete's sets as the work done at each weight, in the order the weights came. */
function workOf({ kg, sets, reps, detail = [] }: DraftLift["hippos"]): Work[] {
  if (detail.length === 0) {
    if (kg === null && sets === null && reps === null) return [];
    return [{ kg: kg || null, completed: reps === null ? null : (sets ?? 1) * reps }];
  }
  const byWeight = new Map<number | null, Work>();
  for (const set of detail) {
    // A station's load is above zero or not given, so unweighted is not given.
    const weight = set.kg || null;
    const held = byWeight.get(weight);
    if (!held) byWeight.set(weight, { kg: weight, completed: set.reps });
    // One set of unknown reps leaves the total unknown, to be filled in.
    else held.completed = held.completed === null || set.reps === null ? null : held.completed + set.reps;
  }
  return [...byWeight.values()];
}

/**
 * Whether a lift is really a MetCon station. One with a failed set is left a
 * lift, since only a lift's set can say its last rep was not made.
 */
function isStation(lift: DraftLift) {
  return REP_STATIONS.has(lift.name)
    && ![lift.hippos, lift.gators].some((side) => side.detail?.some((set) => set.failed));
}

/** A station for each weight used, both athletes' first weights on the first one. */
function stationsOf(lift: DraftLift): AlignedDraft["stations"] {
  const hippos = workOf(lift.hippos);
  const gators = workOf(lift.gators);
  const entry = (work: Work | undefined) => ({
    completed: work?.completed ?? null, seconds: null, kg: work?.kg ?? null,
  });
  return Array.from({ length: Math.max(1, hippos.length, gators.length) }, (_, index) => ({
    name: lift.name,
    unit: "reps",
    // A draft's target must be positive. The form keeps none for these.
    target: Math.max(hippos[index]?.completed ?? 0, gators[index]?.completed ?? 0) || REP_STATIONS.get(lift.name)!,
    block: "metcon",
    hippos: entry(hippos[index]),
    gators: entry(gators[index]),
    fromLift: true,
  }));
}

/**
 * The ATHX stations are not on the lift list, so one described in sets and
 * reps, such as "DB bench 3x10 at 50", is a MetCon station of 30 reps.
 */
export function splitStationLifts(lifts: DraftLift[]) {
  return {
    lifts: lifts.filter((lift) => !isStation(lift)),
    stations: lifts.filter(isStation).flatMap(stationsOf),
  };
}
