"use client";

import { athleteOutline, type AthleteOutline } from "@/lib/athlete-outline";
import { ATHLETES } from "@/lib/domain";
import type { Side } from "./form-model";

/**
 * A box in the form's tables: a soft fill and no border, since a border round
 * every number was most of what made the form hard to read.
 */
export const CELL =
  "h-11 border-transparent bg-foreground/[0.08] px-1 text-center tabular-nums shadow-none dark:bg-foreground/[0.08]";

/** Whose numbers these are: the dot is the athlete's colour. */
export function AthleteName({ side }: { side: Side }) {
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold"
      style={{ color: ATHLETES[side].ink }}
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ background: ATHLETES[side].color }}
      />
      {ATHLETES[side].name}
    </span>
  );
}

/** What each column holds, once above the rows. Every box carries its own name too. */
export function Heads({ grid, labels }: { grid: string; labels: readonly string[] }) {
  return (
    <div aria-hidden="true" className={`${grid} mb-1 text-center text-xs text-muted-foreground`}>
      <span />
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  );
}

export function Panel({
  title,
  outline,
  children,
}: {
  title: string;
  outline: AthleteOutline;
  children: React.ReactNode;
}) {
  return (
    <section {...athleteOutline(outline)} className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}
