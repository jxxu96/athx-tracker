"use client";

import { openSetup } from "@/lib/setup-link";
import { cn } from "@/lib/utils";

/**
 * A pointer to Setup that goes there: it opens Setup on the field it names.
 * A button, since it changes the screen rather than loading a page, drawn as
 * a link inside the sentence it sits in.
 */
export function SetupLink({
  field,
  className,
  children = "Setup",
}: {
  field: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => openSetup(field)}
      className={cn(
        "cursor-pointer font-medium text-foreground underline underline-offset-2 hover:text-foreground/80",
        className,
      )}
    >
      {children}
    </button>
  );
}
