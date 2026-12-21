"use client";

import { useState, type RefObject } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { athleteOutline, type AthleteOutline } from "@/lib/athlete-outline";
import { ATHLETES, typedClock } from "@/lib/domain";
import type { Side } from "./form-model";
import { AthleteName, CELL } from "./panel";

const GRID = "grid grid-cols-[4.5rem_repeat(2,minmax(0,1fr))] items-center gap-1.5";

/** The whole session: each athlete's time and burn, a goal, and a note. */
export function Totals({
  outline,
  columns,
  elapsed,
  elapsedRefs,
  invalidSide,
  onElapsed,
  kcal,
  onKcal,
  goal,
  onGoal,
  notes,
  onNotes,
}: {
  outline: AthleteOutline;
  columns: readonly Side[];
  elapsed: Record<Side, string>;
  elapsedRefs: RefObject<Record<Side, HTMLInputElement | null>>;
  invalidSide: Side | null;
  onElapsed: (side: Side, value: string) => void;
  kcal: Record<Side, string>;
  onKcal: (side: Side, value: string) => void;
  /** Null for a type that asks for no goal. */
  goal: string | null;
  onGoal: (value: string) => void;
  notes: string;
  onNotes: (value: string) => void;
}) {
  // A note already there is always shown, so one AI wrote is read before saving.
  const [adding, setAdding] = useState(false);
  return (
    <section {...athleteOutline(outline)} className="space-y-1.5 rounded-2xl border bg-card p-4 sm:p-5">
      <div className={GRID}>
        <h3 className="text-sm font-semibold">Totals</h3>
        <span aria-hidden="true" className="text-center text-xs text-muted-foreground">elapsed</span>
        <span aria-hidden="true" className="text-center text-xs text-muted-foreground">kcal burned</span>
      </div>
      {columns.map((side) => (
        <div key={side} role="group" aria-label={ATHLETES[side].name} className={GRID}>
          <AthleteName side={side} />
          <Input
            ref={(element) => {
              elapsedRefs.current[side] = element;
            }}
            value={elapsed[side]}
            // The number pad has no colon, so the box puts it in: 2530 is 25:30.
            inputMode="numeric"
            placeholder="mm:ss"
            className={CELL}
            aria-invalid={invalidSide === side}
            aria-label={`${ATHLETES[side].name} elapsed time`}
            onChange={(event) => onElapsed(side, typedClock(event.target.value))}
          />
          {/* Typed from a watch or a machine, or filled by AI. Left empty, the burn is estimated. */}
          <Input
            value={kcal[side]}
            inputMode="numeric"
            placeholder="kcal"
            className={CELL}
            aria-label={`${ATHLETES[side].name} calories burned`}
            onChange={(event) => onKcal(side, event.target.value)}
          />
        </div>
      ))}
      {goal !== null ? (
        <label className={GRID}>
          <span className="text-[13px] text-muted-foreground">Goal time</span>
          <Input
            value={goal}
            inputMode="numeric"
            placeholder="mm:ss"
            className={CELL}
            onChange={(event) => onGoal(typedClock(event.target.value))}
          />
        </label>
      ) : null}
      {adding || notes !== "" ? (
        <Textarea
          aria-label="Notes"
          autoFocus={adding}
          value={notes}
          maxLength={2000}
          rows={3}
          placeholder="How it felt, what to change next time"
          className="mt-3 border-transparent bg-foreground/[0.08] shadow-none dark:bg-foreground/[0.08]"
          // Clearing a note while in it must not take the box away.
          onFocus={() => setAdding(true)}
          onBlur={() => setAdding(false)}
          onChange={(event) => onNotes(event.target.value)}
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="-mb-2 -ml-2 h-11 px-2 text-[13px] text-muted-foreground has-[>svg]:px-2"
          onClick={() => setAdding(true)}
        >
          <Plus /> Add note
        </Button>
      )}
    </section>
  );
}
