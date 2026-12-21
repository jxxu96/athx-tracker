"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import {
  ATHLETES,
  displayLoad,
  typedClock,
  type DistanceUnit,
  type Segment,
  type WeightUnit,
  type Workout,
} from "@/lib/domain";
import { stationUnit } from "@/lib/exercises";
import {
  UNITS,
  circuitNote,
  circuitStation,
  exerciseName,
  loadable,
  stationGroups,
  type Entry,
  type Side,
  type Station,
} from "./form-model";
import { AthleteName, CELL, Heads } from "./panel";
import { DistanceUnits, ExercisePicker, PlainSelect } from "./pickers";

const GRID = "grid grid-cols-[4.5rem_repeat(3,minmax(0,1fr))] items-center gap-1.5";

/** The session's stations, each with a line per athlete. */
export function StationList({
  stations,
  entries,
  columns,
  category,
  unit,
  measured,
  onStation,
  onEntry,
  onDistanceUnit,
  onRemove,
}: {
  stations: readonly Station[];
  entries: Record<Side, readonly Entry[]>;
  columns: readonly Side[];
  category: Workout["category"];
  unit: WeightUnit;
  /** Distance covered, rather than work done at a station. */
  measured: (station: Station) => boolean;
  onStation: (index: number, patch: Partial<Station>) => void;
  onEntry: (side: Side, index: number, patch: Partial<Entry>) => void;
  onDistanceUnit: (index: number, next: DistanceUnit) => void;
  onRemove: (index: number) => void;
}) {
  const isRun = category === "Endurance";
  const isMixed = category === "Mixed";
  if (stations.length === 0)
    return <p className="text-xs text-muted-foreground">No stations yet.</p>;
  return (
    <ul className="divide-y divide-border">
      {stations.map((station, index) => {
        const circuit = circuitStation(station);
        const note = circuitNote(station);
        const loaded = loadable(category, station);
        const name = exerciseName(station.name, station.custom);
        const work = isRun ? "Distance" : measured(station) ? "Covered" : "Done";
        const remove = (
          <Button
            type="button"
            variant="ghost"
            className="-mr-2 size-11 shrink-0 text-muted-foreground"
            aria-label={`Remove station ${index + 1}`}
            onClick={() => onRemove(index)}
          >
            <X />
          </Button>
        );
        return (
          <li key={index} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
            {station.fixed ? (
              <div className="flex items-center justify-between gap-2">
                {/* The circuit's reps are fixed and known, and its weights start in the boxes. */}
                <p className="text-sm font-semibold">
                  {index + 1}. {station.name}
                  {note ? (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">{note}</span>
                  ) : null}
                </p>
                {isMixed ? remove : null}
              </div>
            ) : isRun ? (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Distance and time</p>
                <DistanceUnits unit={station.unit} onChange={(next) => onDistanceUnit(index, next)} />
              </div>
            ) : (
              <ExercisePicker
                label="Station"
                choice={station.name}
                custom={station.custom}
                groups={stationGroups(station.block)}
                // A MetCon station starts at the chosen station's unit,
                // calories for a row. Endurance work keeps its own.
                onChoice={(value) =>
                  onStation(
                    index,
                    station.block === "metcon"
                      ? { name: value, unit: stationUnit(value) }
                      : { name: value },
                  )
                }
                onCustom={(value) => onStation(index, { custom: value })}
              >
                {measured(station) ? (
                  <DistanceUnits unit={station.unit} onChange={(next) => onDistanceUnit(index, next)} />
                ) : (
                  <PlainSelect
                    aria-label="Unit"
                    className="text-[13px] font-normal"
                    value={station.unit}
                    onChange={(event) => onStation(index, { unit: event.target.value as Segment["unit"] })}
                  >
                    {UNITS.map((value) => (
                      <NativeSelectOption key={value} value={value}>
                        {value}
                      </NativeSelectOption>
                    ))}
                  </PlainSelect>
                )}
                {remove}
              </ExercisePicker>
            )}
            <div>
              <Heads grid={GRID} labels={[station.unit, "time", loaded ? unit : ""]} />
              <div className="space-y-1.5">
                {columns.map((side) => {
                  const entry = entries[side][index];
                  const prescribed = circuit?.kg?.[side];
                  return (
                    <div key={side} role="group" aria-label={ATHLETES[side].name} className={GRID}>
                      <AthleteName side={side} />
                      <Input
                        value={entry?.completed ?? ""}
                        inputMode="decimal"
                        className={CELL}
                        aria-label={`${work} (${station.unit})`}
                        onChange={(event) => onEntry(side, index, { completed: event.target.value })}
                      />
                      <Input
                        value={entry?.time ?? ""}
                        inputMode="numeric"
                        placeholder="mm:ss"
                        className={CELL}
                        aria-label="Time"
                        onChange={(event) => onEntry(side, index, { time: typedClock(event.target.value) })}
                      />
                      {loaded ? (
                        <Input
                          value={entry?.load ?? ""}
                          inputMode="decimal"
                          className={CELL}
                          aria-label={`${ATHLETES[side].name} ${name || `station ${index + 1}`} load`}
                          placeholder={prescribed ? displayLoad(prescribed, unit) : ""}
                          onChange={(event) =>
                            onEntry(side, index, { load: event.target.value, prefilled: false })
                          }
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
