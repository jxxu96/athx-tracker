"use client";

import { DayButtons, Field } from "@/components/form-controls";
import { Input } from "@/components/ui/input";
import { athleteOutline, type AthleteOutline } from "@/lib/athlete-outline";
import { formatDay } from "@/lib/client";
import { PRESETS, type Workout } from "@/lib/domain";
import { CATEGORIES, SAVED_CATEGORIES, dateTitle, type Format } from "./form-model";
import { FormatButtons } from "./pickers";

/** Solidcore and tennis name the minutes their tap fills in. */
const minutesOf = (category: Workout["category"]) =>
  PRESETS.find((preset) => preset.category === category)?.minutes;

/**
 * When it was, what it is called and what type it is. The first two start
 * right for most sessions, so they are one line until opened; the type is
 * always out, being the one that changes.
 */
export function SessionDetails({
  outline,
  open,
  onOpenChange,
  today,
  day,
  onDay,
  time,
  onTime,
  title,
  onTitle,
  category,
  onCategory,
  customCategory,
  onCustomCategory,
  format,
  onFormat,
}: {
  outline: AthleteOutline;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  day: string;
  onDay: (day: string) => void;
  time: string;
  onTime: (time: string) => void;
  title: string;
  onTitle: (title: string) => void;
  category: Workout["category"];
  onCategory: (category: Workout["category"]) => void;
  customCategory: string;
  onCustomCategory: (name: string) => void;
  /** Whose the entry being edited is. A new session is the header switch's, and has none. */
  format?: Format;
  onFormat: (format: Format) => void;
}) {
  return (
    <section {...athleteOutline(outline)} className="space-y-3 rounded-2xl border bg-card p-4 pt-1.5 sm:p-5 sm:pt-2.5">
      <div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
          className="flex h-11 w-full items-center justify-between gap-3 rounded-md text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="min-w-0 truncate">
            <span className="font-semibold">
              {formatDay(day, today)}
              {time ? `, ${time}` : ""}
            </span>
            <span className="text-muted-foreground"> · {title.trim() || dateTitle(day)}</span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{open ? "Done" : "Edit"}</span>
        </button>
        {/* Out of sight rather than gone, so what is typed here stays put. */}
        <div hidden={!open}>
          <div className="space-y-4 pt-1 pb-2">
            <DayButtons today={today} day={day} onChange={onDay} time={time} onTimeChange={onTime} />
            {format ? <FormatButtons value={format} onChange={onFormat} /> : null}
            <Field label="Session">
              <Input
                value={title}
                maxLength={120}
                placeholder={dateTitle(day)}
                onChange={(event) => onTitle(event.target.value)}
              />
            </Field>
          </div>
        </div>
      </div>
      <div role="group" aria-label="Type" className="flex flex-wrap gap-1.5">
        {(category === "YTW" ? SAVED_CATEGORIES : CATEGORIES).map((value) => {
          const minutes = minutesOf(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => onCategory(value)}
              className="h-11 rounded-lg bg-foreground/[0.08] px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {value}
              {minutes ? <span className="font-normal"> {minutes}m</span> : null}
            </button>
          );
        })}
      </div>
      {category === "Other" ? (
        <Field label="What was it?">
          <Input
            value={customCategory}
            maxLength={60}
            placeholder="Hiking, yoga, climbing…"
            onChange={(event) => onCustomCategory(event.target.value)}
          />
        </Field>
      ) : null}
    </section>
  );
}
