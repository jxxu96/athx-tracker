"use client";

import { SlideThumb } from "@/components/slide-thumb";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { athleteOutline } from "@/lib/athlete-outline";
import { ATHLETES, type DistanceUnit, type Segment } from "@/lib/domain";
import { EXERCISES } from "@/lib/exercises";
import { cn } from "@/lib/utils";
import { OTHER, type Format, type Groups } from "./form-model";
import { CELL } from "./panel";

const DISTANCE_CHOICES: readonly { value: DistanceUnit; name: string }[] = [
  { value: "m", name: "meters" },
  { value: "km", name: "kilometers" },
  { value: "mi", name: "miles" },
];

/** Metres, kilometres, or miles. The number in the box converts with the choice. */
export function DistanceUnits({
  unit,
  onChange,
}: {
  unit: Segment["unit"];
  onChange: (next: DistanceUnit) => void;
}) {
  return (
    <div role="group" aria-label="Distance unit" className="relative isolate flex w-fit rounded-full bg-muted p-0.5">
      <SlideThumb />
      {DISTANCE_CHOICES.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={option.name}
          aria-pressed={unit === option.value}
          onClick={() => onChange(option.value)}
          className="rounded-full px-2.5 py-1 text-xs font-medium transition-colors aria-pressed:bg-background aria-pressed:shadow-sm"
        >
          {option.value}
        </button>
      ))}
    </div>
  );
}

/** A select that reads as the row's own text, with only its arrow to say so. */
export function PlainSelect({ className, ...props }: React.ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect
      {...props}
      className={cn(
        "h-11 field-sizing-content border-transparent bg-transparent pl-0 text-base font-semibold text-ellipsis shadow-none dark:bg-transparent dark:hover:bg-transparent",
        className,
      )}
    />
  );
}

export function ExercisePicker({
  label,
  choice,
  custom,
  groups = EXERCISES,
  onChoice,
  onCustom,
  children,
}: {
  label: string;
  choice: string;
  custom: string;
  /** What the list offers. Other follows it, for anything it lacks. */
  groups?: Groups;
  onChoice: (value: string) => void;
  onCustom: (value: string) => void;
  /** What sits at the end of the name's line: its unit, or its X. */
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <PlainSelect
            aria-label={label}
            value={choice}
            onChange={(event) => onChoice(event.target.value)}
          >
            <NativeSelectOption value="">Choose…</NativeSelectOption>
            {groups.map((group) => (
              <NativeSelectOptGroup key={group.group} label={group.group}>
                {group.items.map((item) => (
                  <NativeSelectOption key={item} value={item}>
                    {item}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
            <NativeSelectOption value={OTHER}>Other…</NativeSelectOption>
          </PlainSelect>
        </div>
        {children}
      </div>
      {choice === OTHER ? (
        <Input
          value={custom}
          maxLength={80}
          placeholder="Exercise name"
          className={`${CELL} px-3 text-left`}
          aria-label="Name it"
          onChange={(event) => onCustom(event.target.value)}
        />
      ) : null}
    </div>
  );
}

const FORMAT_OPTIONS: readonly {
  value: Format;
  label: string;
  dots: readonly string[];
}[] = [
  { value: "hippos", label: "Hippos", dots: [ATHLETES.hippos.color] },
  { value: "gators", label: "Gators", dots: [ATHLETES.gators.color] },
  {
    value: "pairs",
    label: "Both",
    dots: [ATHLETES.hippos.color, ATHLETES.gators.color],
  },
];

export function FormatButtons({
  value,
  onChange,
}: {
  value: Format;
  onChange: (next: Format) => void;
}) {
  return (
    <div>
      <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">
        Athlete
      </Label>
      <div role="group" aria-label="Athlete" className="grid grid-cols-3 gap-1.5">
        {FORMAT_OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={selected}
              {...(selected
                ? athleteOutline(option.value === "pairs" ? "both" : option.value, "accent")
                : {})}
              className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg border-2 px-2 py-2.5 text-xs font-medium whitespace-nowrap transition-colors aria-pressed:bg-accent aria-pressed:font-semibold"
            >
              <span className="flex shrink-0 gap-0.5" aria-hidden="true">
                {option.dots.map((color) => (
                  <span
                    key={color}
                    className="size-2 rounded-full"
                    style={{ background: color }}
                  />
                ))}
              </span>
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
