"use client";

import { ChevronDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  ATHLETES,
  formatLiftSets,
  formatWeight,
  liftTop,
  parseLoad,
  type WeightUnit,
} from "@/lib/domain";
import type { LastLift } from "@/lib/last-lift";
import { num, type LiftSide, type SetDraft, type Side } from "./form-model";
import { AthleteName, CELL, Heads } from "./panel";

/** The name, three boxes, and a narrow end for the arrow or a set's X. */
const GRID = "grid grid-cols-[4.5rem_repeat(3,minmax(0,1fr))_1.75rem] items-center gap-1.5";

/** One athlete's sets: one line for all of them, or a line for each. */
export function LiftSets({
  side,
  entry,
  unit,
  liftName,
  heads,
  last,
  lastDay,
  onUseLast,
  onToggle,
  onSimple,
  onSet,
  onAdd,
  onRemove,
}: {
  side: Side;
  entry: LiftSide;
  unit: WeightUnit;
  liftName: string;
  /** Name the columns above this line. The one under it, alike, need not. */
  heads: boolean;
  /** This athlete's last time at the lift, offered to copy. */
  last: LastLift | null;
  lastDay: string;
  onUseLast: () => void;
  onToggle: () => void;
  onSimple: (patch: Partial<Pick<LiftSide, "kg" | "sets" | "reps">>) => void;
  onSet: (index: number, patch: Partial<SetDraft>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  const who = ATHLETES[side].name;
  const parsed = entry.detail.flatMap((set, index) => {
    const kg = parseLoad(set.kg, unit, set.savedKg);
    const reps = Math.round(num(set.reps) || 0);
    return kg !== null && reps >= 1 ? [{ kg, reps, failed: Boolean(set.failed), index }] : [];
  });
  const missed = parsed.flatMap((set) => (set.failed ? [set.index + 1] : []));
  const same = parsed.length > 0 && parsed.every((set) => set.kg === parsed[0].kg && set.reps === parsed[0].reps);
  const top = parsed.length > 0 ? liftTop(parsed.map(({ kg, reps }) => ({ kg, reps }))) : null;
  const lastSets = last ? formatLiftSets(last.lift, unit) : "";
  // Offered until there is a weight: after that it is one more line to read past.
  const unweighted = entry.advanced
    ? entry.detail.every((set) => set.kg.trim() === "")
    : entry.kg.trim() === "";
  const toggle = (
    <button
      type="button"
      aria-expanded={entry.advanced}
      aria-label={`${who} advanced sets`}
      title={entry.advanced ? "One line for every set" : "A weight and reps for each set"}
      onClick={onToggle}
      className="flex h-11 w-full items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ChevronDown
        aria-hidden="true"
        className={`size-4 transition-transform motion-reduce:transition-none ${entry.advanced ? "rotate-180" : ""}`}
      />
    </button>
  );
  return (
    <div role="group" aria-label={who}>
      {entry.advanced ? (
        <>
          <div className={GRID}>
            <AthleteName side={side} />
            {[unit, "reps", "fail"].map((label) => (
              <span key={label} aria-hidden="true" className="text-center text-xs text-muted-foreground">
                {label}
              </span>
            ))}
            {toggle}
          </div>
          <ul className="space-y-1.5">
            {entry.detail.map((set, index) => (
              <li key={index} className={GRID}>
                <span className="pl-3.5 text-xs text-muted-foreground">Set {index + 1}</span>
                <Input
                  value={set.kg}
                  inputMode="decimal"
                  className={CELL}
                  aria-label={`${who} set ${index + 1} weight`}
                  onChange={(event) => onSet(index, { kg: event.target.value })}
                />
                <Input
                  value={set.reps}
                  inputMode="numeric"
                  className={CELL}
                  aria-label={`${who} set ${index + 1} reps`}
                  onChange={(event) => onSet(index, { reps: event.target.value })}
                />
                {/* The label is the box's room to be tapped; the box is named itself. */}
                <label className="flex h-11 items-center justify-center">
                  <Checkbox
                    className="size-5"
                    checked={Boolean(set.failed)}
                    aria-label={`${who} set ${index + 1} failed the final rep`}
                    title="Failed the final rep"
                    onCheckedChange={(value) => onSet(index, { failed: value === true })}
                  />
                </label>
                {entry.detail.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 w-full px-0 text-muted-foreground has-[>svg]:px-0"
                    aria-label={`${who} remove set ${index + 1}`}
                    onClick={() => onRemove(index)}
                  >
                    <X />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-3 pl-3.5">
            {entry.detail.length < 50 ? (
              <Button
                type="button"
                variant="ghost"
                className="-ml-2 h-11 px-2 text-xs has-[>svg]:px-2"
                aria-label={`${who} add set`}
                onClick={onAdd}
              >
                <Plus /> Set
              </Button>
            ) : null}
            {top ? (
              <p className="text-[11px] text-muted-foreground">
                {same
                  ? `${parsed.length}×${parsed[0].reps} at ${formatWeight(parsed[0].kg, unit)}`
                  : `Heaviest ${formatWeight(top.kg, unit)} ${top.sets}×${top.reps}`}
                {missed.length > 0
                  ? ` · last rep failed on set ${missed.join(", ")}`
                  : ""}
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <>
          {heads ? <Heads grid={GRID} labels={[unit, "sets", "reps"]} /> : null}
          <div className={GRID}>
            <AthleteName side={side} />
            <Input
              value={entry.kg}
              inputMode="decimal"
              className={CELL}
              aria-label={unit}
              onChange={(event) => onSimple({ kg: event.target.value })}
            />
            {/* No placeholder: a grey 3 and 5 read as values and saved as one
                set of one. Choosing the lift fills real defaults instead. */}
            <Input
              value={entry.sets}
              inputMode="numeric"
              className={CELL}
              aria-label="Sets"
              onChange={(event) => onSimple({ sets: event.target.value })}
            />
            <Input
              value={entry.reps}
              inputMode="numeric"
              className={CELL}
              aria-label="Reps"
              onChange={(event) => onSimple({ reps: event.target.value })}
            />
            {toggle}
          </div>
        </>
      )}
      {last && unweighted ? (
        <button
          type="button"
          onClick={onUseLast}
          aria-label={`Use ${who}' last ${liftName}: ${lastSets}, ${lastDay}`}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md pr-1 pl-3.5 text-left text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="min-w-0">
            Last <span className="font-medium tabular-nums text-foreground">{lastSets}</span> · {lastDay}
          </span>
          <span className="shrink-0 font-semibold text-foreground">Use</span>
        </button>
      ) : null}
    </div>
  );
}
