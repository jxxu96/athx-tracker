import { test } from "node:test";
import assert from "node:assert/strict";
import { METCON, type RecordItem, type Segment, type Workout } from "./domain.ts";
import { journalSummary } from "./summary.ts";
import { stationBestTable, stationBests, type StationBests } from "./station-bests.ts";

const TODAY = "2026-11-11";

const workout = (over: Partial<Workout> = {}): Workout => ({
  id: "w",
  kind: "workout",
  athlete: "gators",
  day: TODAY,
  title: "Session",
  category: "MetCon",
  customCategory: "",
  seconds: 0,
  notes: "",
  segments: [],
  fatigue: 10,
  transition: 0,
  goal: null,
  context: "solo",
  lifts: [],
  ...over,
});

/** A circuit station done whole, as the form saves it. */
const station = (name: string, seconds: number, over: Partial<Segment> = {}): Segment => {
  const circuit = METCON.find((item) => item.name === name)!;
  return {
    name, unit: circuit.unit, target: circuit.target, completed: circuit.target, seconds, block: "metcon",
    ...(circuit.kg ? { kg: circuit.kg.gators } : {}),
    ...over,
  };
};

test("a station's best is the quickest whole station, and the first day it was that quick", () => {
  const records: RecordItem[] = [
    workout({ day: "2026-11-10", segments: [station("Burpees over bench", 95)] }),
    workout({ day: "2026-11-01", segments: [station("Burpees over bench", 90)] }),
    workout({ day: "2026-11-05", segments: [station("Burpees over bench", 90)] }),
    // Dated ahead, so not done yet.
    workout({ day: "2026-11-12", segments: [station("Burpees over bench", 60)] }),
  ];
  assert.deepEqual(stationBests(records, TODAY).gators, { "Burpees over bench": { seconds: 90, day: "2026-11-01" } });
});

test("only the station's whole race work counts, with a time", () => {
  const records: RecordItem[] = [
    // Split in pairs: half the calories is not the station.
    workout({ context: "pairs", segments: [station("Opening row", 70, { completed: 20 })] }),
    // More than the race asks is not the race's work either.
    workout({ segments: [station("Opening row", 200, { target: 50, completed: 50 })] }),
    // Stopped short of a bigger target, the calories done are the race's.
    workout({ day: "2026-11-09", segments: [station("Opening row", 190, { target: 50, completed: 40 })] }),
    workout({ segments: [station("Opening row", 0)] }),
    // A station added in Mixed saves its work as its target.
    workout({ category: "Mixed", segments: [station("DB bench press", 80)] }),
    // A row by its own name is not the opening row.
    workout({ category: "Mixed", segments: [station("Opening row", 150, { name: "Row" })] }),
  ];
  assert.deepEqual(stationBests(records, TODAY).gators, {
    "Opening row": { seconds: 190, day: "2026-11-09" },
    "DB bench press": { seconds: 80, day: TODAY },
  });
});

test("a name is matched the way the list spells it, and a distance in its own unit", () => {
  const records: RecordItem[] = [
    workout({ segments: [station("Sandbag carry", 55, { name: "sandbag carry" })] }),
    workout({ segments: [station("Sandbag carry", 40, { unit: "km", target: 0.06, completed: 0.06 })] }),
  ];
  assert.deepEqual(stationBests(records, TODAY).gators, { "Sandbag carry": { seconds: 55, day: TODAY } });
});

test("lighter than race weight is not a best; the rack's race weight, heavier and unrecorded are", () => {
  const hippos = (seconds: number, kg?: number) =>
    workout({ athlete: "hippos", segments: [station("DB ground to overhead", seconds, { kg })] });
  // Hippos' 7.5 kg is offered as 15 lb, which saves as 6.8 kg.
  assert.deepEqual(stationBests([hippos(60, 5), hippos(70, 6.8)], TODAY).hippos, {
    "DB ground to overhead": { seconds: 70, day: TODAY },
  });
  assert.equal(stationBests([hippos(60, 10)], TODAY).hippos["DB ground to overhead"]?.seconds, 60);
  assert.equal(stationBests([hippos(65)], TODAY).hippos["DB ground to overhead"]?.seconds, 65);
  // Gators' race weight is heavier, so Hippos' is not Gators'.
  const gators = workout({ segments: [station("DB ground to overhead", 50, { kg: 7.5 })] });
  assert.deepEqual(stationBests([gators], TODAY).gators, {});
  // A row has no race weight, so any load stands.
  const row = workout({ segments: [station("Closing row", 150, { kg: 1 })] });
  assert.equal(stationBests([row], TODAY).gators["Closing row"]?.seconds, 150);
});

test("each of you has your own bests, and Together counts for neither", () => {
  const records: RecordItem[] = [
    workout({ athlete: "hippos", segments: [station("Sandbag squats", 100, { kg: 20 })] }),
    workout({ segments: [station("Sandbag squats", 80)] }),
    workout({ athlete: "team", context: "pairs", segments: [station("Sandbag squats", 40)] }),
  ];
  const bests = stationBests(records, TODAY);
  assert.equal(bests.hippos["Sandbag squats"]?.seconds, 100);
  assert.equal(bests.gators["Sandbag squats"]?.seconds, 80);
});

test("the server works the bests out over the whole journal", () => {
  const records: RecordItem[] = [workout({ segments: [station("Burpees over bench", 75)] })];
  assert.deepEqual(journalSummary(records, undefined, TODAY).stationBests, {
    hippos: {},
    gators: { "Burpees over bench": { seconds: 75, day: TODAY } },
  });
});

test("the phone answers for the days it holds whole, and the journal for the older ones", () => {
  const bests = (gators: StationBests["gators"]): StationBests => ({ hippos: {}, gators });
  const phone = bests({ "Opening row": { seconds: 160, day: "2026-11-08" } });
  // Older than the phone holds and quicker: the journal's stands.
  const older = bests({ "Opening row": { seconds: 150, day: "2026-10-01" }, "Closing row": { seconds: 170, day: "2026-09-01" } });
  assert.deepEqual(stationBestTable(phone, older, "2026-10-15"), older);
  // Slower than the phone's: the phone's stands.
  const slower = bests({ "Opening row": { seconds: 165, day: "2026-10-01" } });
  assert.deepEqual(stationBestTable(phone, slower, "2026-10-15"), phone);
  // Within the days the phone holds, a best it no longer has was deleted here.
  const deleted = bests({ "Opening row": { seconds: 140, day: "2026-11-01" } });
  assert.deepEqual(stationBestTable(phone, deleted, "2026-10-15"), phone);
  // The whole journal on the phone, or no answer from the server: the phone's.
  assert.deepEqual(stationBestTable(phone, older, null), phone);
  assert.deepEqual(stationBestTable(phone, undefined, "2026-10-15"), phone);
});
