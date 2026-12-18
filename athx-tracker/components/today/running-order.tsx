"use client";

import { dayToDate, daysBetween, formatDay } from "@/lib/client";
import { ATHLETES, formatTime, formatWeight, type WeightUnit } from "@/lib/domain";
import { RACE_ATHLETES } from "@/lib/race";
import {
  DUE_DAYS,
  FRESH_DAYS,
  RUNNING_ORDER,
  TIMES_A_WEEK,
  TWICE_WEEKLY,
  WEEK_DAYS,
  recency,
  seenLabel,
  seenSpoken,
  staleCount,
  weekLabel,
  weekSpoken,
  weekStrip,
  type Recency,
  type Seen,
  type SeenTable,
  type StripDay,
  type WeekCount,
  type WeekTable,
} from "@/lib/running-order";
import type { StationBest, StationBests } from "@/lib/station-bests";

/** Each zone's steps with their place in the whole day, 1 to 12. */
const NUMBERED = RUNNING_ORDER.map((zone, index) => {
  const before = RUNNING_ORDER.slice(0, index).reduce((sum, earlier) => sum + earlier.steps.length, 0);
  return { ...zone, steps: zone.steps.map((step, at) => ({ ...step, number: before + at + 1 })) };
});
const STEPS = RUNNING_ORDER.reduce((sum, zone) => sum + zone.steps.length, 0);

/** The pill: its colour is how long ago, and its words say the same for anyone who cannot see it. */
function Pill({ band, children }: { band: Recency; children: React.ReactNode }) {
  return (
    <span
      data-recency={band}
      className="inline-flex items-center gap-1 rounded-full bg-(--recency-fill) px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap tabular-nums text-(--recency-ink)"
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-(--recency)" />
      {children}
    </span>
  );
}

/**
 * When one of you last did a workout. The day itself shows beside it where
 * there is room, is on hover where there is not, and is always read out.
 * Today and yesterday are already their own day.
 */
function Since({ seen, today }: { seen: Seen; today: string }) {
  const day = seen && !seen.onOrBefore && daysBetween(seen.day, today) > 1 ? formatDay(seen.day, today) : null;
  return (
    <span title={day ? `Last done ${day}` : undefined} className="whitespace-nowrap">
      <Pill band={recency(seen, today)}>
        <span aria-hidden="true">{seenLabel(seen, today)}</span>
        <span className="sr-only">
          Last done {seenSpoken(seen, today)}
          {day ? `, ${day}` : ""}
        </span>
      </Pill>
      {day ? (
        <span aria-hidden="true" className="ml-1.5 hidden text-[11px] text-muted-foreground sm:inline">
          {day}
        </span>
      ) : null}
    </span>
  );
}

const LETTER = new Intl.DateTimeFormat("en-GB", { weekday: "narrow", timeZone: "UTC" });

/** A day on the strip: filled in your colour when done, a ring when not, faint when not known. */
function Mark({ state, color }: { state: StripDay["state"]; color: string }) {
  if (state === "done") return <span className="size-1.5 rounded-full sm:size-2" style={{ background: color }} />;
  if (state === "unknown") return <span className="size-1.5 rounded-full bg-muted-foreground/30 sm:size-2" />;
  return <span className="size-1.5 rounded-full border border-muted-foreground/60 sm:size-2" />;
}

/**
 * The last WEEK_DAYS, oldest first and today last, a mark over each day's
 * initial, so when it was done shows as well as how often. Today's initial is
 * the dark one.
 */
function Strip({ count, color, today }: { count: WeekCount; color: string; today: string }) {
  return (
    <span aria-hidden="true" className="grid shrink-0 grid-cols-[repeat(7,0.375rem)] gap-x-0.5 sm:grid-cols-[repeat(7,0.5rem)] sm:gap-x-1">
      {weekStrip(count, today).map(({ day, state }) => (
        <span key={day} data-state={state} className="flex flex-col items-center gap-0.5">
          <Mark state={state} color={color} />
          <span
            className={
              day === today
                ? "text-[8px] leading-none font-bold text-foreground sm:text-[9px]"
                : "text-[8px] leading-none font-medium text-muted-foreground sm:text-[9px]"
            }
          >
            {LETTER.format(dayToDate(day))}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * Which of the last WEEK_DAYS one of you did it on, as a strip in your
 * colour, and the count beside it against twice. Hover names the days, and
 * they are always read out.
 */
function Week({ count, color, today }: { count: WeekCount; color: string; today: string }) {
  const met = count.on.length >= TIMES_A_WEEK;
  const spoken = weekSpoken(count, today);
  return (
    <span
      data-week={count.on.length}
      data-twice={met ? "met" : "short"}
      data-days={count.on.join(" ")}
      title={spoken}
      className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] leading-4 tabular-nums"
    >
      <Strip count={count} color={color} today={today} />
      <span aria-hidden="true" className={met ? "font-medium" : "text-muted-foreground"}>
        {weekLabel(count)}
      </span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

/**
 * The quickest one of you has done a MetCon X station, all of it at race
 * weight. The day it was done is on hover and read out; a dash until there
 * is one.
 */
function Best({ best, today }: { best: StationBest | undefined; today: string }) {
  const day = best ? formatDay(best.day, today) : null;
  return (
    <span
      data-best={best ? best.seconds : ""}
      title={best ? `Best ${formatTime(best.seconds)}, ${day}` : undefined}
      className="mt-0.5 block px-1.5 text-[11px] leading-4 whitespace-nowrap tabular-nums text-muted-foreground"
    >
      <span aria-hidden="true">
        Best <span className="font-medium text-foreground">{best ? formatTime(best.seconds) : "—"}</span>
      </span>
      <span className="sr-only">{best ? `Best time ${formatTime(best.seconds)}, ${day}` : "No best time yet"}</span>
    </span>
  );
}

/** The folded line: how many workouts each of you has let go red. */
export function runningOrderLine(seen: SeenTable, today: string) {
  const counts = RACE_ATHLETES.map((athlete) => ({ athlete, stale: staleCount(seen, athlete, today) }));
  if (counts.every(({ stale }) => stale === 0)) return `All ${STEPS} done in the last ${DUE_DAYS} days`;
  return `Not done in ${DUE_DAYS} days: ${counts
    .map(({ athlete, stale }) => `${ATHLETES[athlete].name} ${stale}`)
    .join(" · ")}`;
}

/**
 * Race day, every workout in the order it is run, with what each asks of
 * each of you and when each of you last did it: green within FRESH_DAYS,
 * yellow within DUE_DAYS, red past that or never. The lifts, the run and the
 * rows also count the last WEEK_DAYS against twice, and each MetCon X station
 * shows the quickest each of you has done it.
 */
export function RunningOrder({
  seen,
  week,
  bests,
  today,
  unit,
}: {
  seen: SeenTable;
  week: WeekTable;
  bests: StationBests;
  today: string;
  unit: WeightUnit;
}) {
  return (
    <>
      <table className="w-full table-fixed text-left text-xs">
        <caption className="sr-only">
          Race day in order: what each workout asks of each of you, and when each of you last did it
        </caption>
        <colgroup>
          <col className="w-5" />
          <col />
          <col className="w-20 sm:w-40" />
          <col className="w-20 sm:w-40" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="p-0">
              <span className="sr-only">Order</span>
            </th>
            <th scope="col" className="p-0">
              <span className="sr-only">Workout</span>
            </th>
            {RACE_ATHLETES.map((athlete) => (
              <th
                key={athlete}
                scope="col"
                className="pb-0.5 pl-1.5 text-[11px] font-medium"
                style={{ color: ATHLETES[athlete].ink }}
              >
                <span className="flex items-center gap-1 px-1.5">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: ATHLETES[athlete].color }}
                  />
                  {ATHLETES[athlete].name}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {NUMBERED.map((zone) => (
          <tbody key={zone.key}>
            <tr>
              <th scope="rowgroup" colSpan={4} className="pt-3 pb-1.5 text-left font-normal">
                <span className="text-[11px] font-semibold tracking-wider uppercase">{zone.name}</span>
                <span className="ml-2 text-[11px] text-muted-foreground">{zone.time}</span>
              </th>
            </tr>
            {zone.steps.map((step) => (
              <tr key={step.number} className="border-t">
                <td className="py-2 align-top text-[11px] leading-4 tabular-nums text-muted-foreground">
                  {step.number}
                </td>
                <th scope="row" className="py-2 pr-1 align-top font-normal">
                  <span className="block leading-4 font-medium">{step.name}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                    {step.asks.join(" · ")}
                  </span>
                </th>
                {RACE_ATHLETES.map((athlete) => (
                  <td key={athlete} className="py-2 pl-1.5 align-top">
                    <Since seen={seen[athlete][step.movement]} today={today} />
                    {TWICE_WEEKLY.includes(step.movement) ? (
                      <Week count={week[athlete][step.movement]} color={ATHLETES[athlete].color} today={today} />
                    ) : null}
                    {step.kg ? (
                      <span className="mt-0.5 block px-1.5 text-[11px] leading-4 whitespace-nowrap tabular-nums text-muted-foreground">
                        {formatWeight(step.kg[athlete], unit)}
                        {step.per ?? ""}
                      </span>
                    ) : null}
                    {zone.key === "metcon" ? <Best best={bests[athlete][step.name]} today={today} /> : null}
                  </td>
                ))}
              </tr>
            ))}
            {zone.then ? (
              <tr>
                <td colSpan={4} className="pt-1.5 pb-0">
                  <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span aria-hidden="true" className="flex-1 border-t border-dashed" />
                    {zone.then}
                    <span aria-hidden="true" className="flex-1 border-t border-dashed" />
                  </span>
                </td>
              </tr>
            ) : null}
          </tbody>
        ))}
      </table>
      <p className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3 text-[11px] text-muted-foreground">
        <span className="mr-0.5">Last done</span>
        <Pill band="fresh">≤{FRESH_DAYS}d</Pill>
        <Pill band="due">≤{DUE_DAYS}d</Pill>
        <Pill band="stale">&gt;{DUE_DAYS}d or never</Pill>
      </p>
      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="mr-0.5">Last {WEEK_DAYS} days to today, lifts, run and rows</span>
        <span className="inline-flex items-center gap-1">
          <Mark state="done" color="var(--muted-foreground)" />
          done
        </span>
        <span className="inline-flex items-center gap-1">
          <Mark state="missed" color="var(--muted-foreground)" />
          not
        </span>
        <span>· aim {TIMES_A_WEEK}×</span>
      </p>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Best: your quickest at a MetCon X station, all of its work at race weight
      </p>
    </>
  );
}
