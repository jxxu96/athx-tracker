"use client";

import { useRef, type ComponentProps, type MouseEvent } from "react";
import type { ExternalToast } from "sonner";
import { Toaster } from "@/components/ui/sonner";

/** How far a press may move and still be a tap. Further is a drag, Sonner's to judge. */
const TAP_SLOP_PX = 10;

/** Its close button kept in view. Every other popup has one out of sight, for a tap to press. */
export const withCloseButton = {
  closeButton: true,
  classNames: { closeButton: "athx-close-shown" },
} satisfies ExternalToast;

/**
 * The popups at the top. A tap on one sends it away as a swipe up does.
 * Sonner has no tap of its own and keeps each popup's id to itself, so every
 * popup is given a close button, hidden unless it asks for one
 * (`withCloseButton`, and `app/globals.css`), and the tap presses it: Sonner's
 * own way to send that one away. A popup's own buttons do what they say.
 */
export function Popups(props: ComponentProps<typeof Toaster>) {
  const pressedAt = useRef<{ x: number; y: number } | null>(null);

  const tapAway = (event: MouseEvent) => {
    const from = pressedAt.current;
    pressedAt.current = null;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button, a")) return;
    const popup = target.closest<HTMLElement>("[data-sonner-toast]");
    // Already on its way out, swiped or timed out.
    if (!popup || popup.dataset.removed === "true") return;
    // A drag Sonner did not take as a swipe leaves the popup where it is.
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > TAP_SLOP_PX) return;
    popup.querySelector<HTMLButtonElement>("[data-close-button]")?.click();
  };

  return (
    <div
      className="contents"
      onPointerDown={(event) => {
        pressedAt.current = { x: event.clientX, y: event.clientY };
      }}
      onClick={tapAway}
    >
      <Toaster closeButton {...props} />
    </div>
  );
}
