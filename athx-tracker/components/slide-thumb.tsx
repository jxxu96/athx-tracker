"use client";

import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * The marker of a row of choices, which slides to the chosen one instead of
 * the chosen one lighting up where it is. It goes first in the row, and the
 * row is `relative isolate` so the marker sits behind the buttons.
 *
 * The chosen one is the button with aria-pressed="true", or aria-current="page"
 * in a nav. The marker covers that button, or the element inside it marked
 * data-slide-hug if it has one. None chosen, and it fades out where it is.
 *
 * Until it has placed itself, as in the page the server sends, the chosen
 * button keeps the fill it marks itself with. After that the row carries
 * data-slide-ready and globals.css takes that fill away, or the button's own
 * would jump while the marker slid.
 */
export function SlideThumb({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const thumb = ref.current;
    const track = thumb?.parentElement;
    if (!thumb || !track) return;
    let last = "";

    /** Slides when the choice changes; a row reflowing just moves it. */
    const place = (slide: boolean) => {
      const chosen = track.querySelector<HTMLElement>(
        ':scope > [aria-pressed="true"], :scope > [aria-current="page"]',
      );
      const target = chosen?.querySelector<HTMLElement>("[data-slide-hug]") ?? chosen;
      const box = target ? within(target, track) : null;
      if (!box) {
        // Nothing chosen, or the row is hidden: a hidden row is measured again
        // when it is shown, since its size changes then.
        thumb.removeAttribute("data-shown");
        last = "";
        return;
      }
      const at = `${box.x} ${box.y} ${box.width} ${box.height}`;
      if (at === last) return;
      last = at;
      // Coming back from hidden, it appears where it belongs rather than
      // sliding in from wherever it was last.
      const jump = !slide || !thumb.hasAttribute("data-shown");
      if (jump) thumb.setAttribute("data-instant", "");
      thumb.style.transform = `translate(${box.x}px, ${box.y}px)`;
      thumb.style.width = `${box.width}px`;
      thumb.style.height = `${box.height}px`;
      thumb.setAttribute("data-shown", "");
      track.setAttribute("data-slide-ready", "");
      if (jump) {
        // Read the layout, so the jump is applied before transitions are back.
        void thumb.offsetWidth;
        thumb.removeAttribute("data-instant");
      }
    };

    const resized = new ResizeObserver(() => place(false));
    const watch = () => {
      resized.observe(track);
      for (const child of track.children) if (child !== thumb) resized.observe(child);
    };
    // Mutations are delivered after React's commit and before the next paint,
    // so the marker moves in the same frame as the choice.
    const changed = new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) watch();
      place(true);
    });
    place(false);
    watch();
    changed.observe(track, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "aria-current"],
    });
    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn("athx-slide-thumb rounded-full bg-background shadow-sm", className)}
      {...rest}
    />
  );
}

/**
 * Where an element sits inside the row, from layout offsets, which a scale
 * on a parent (a dialog opening) does not distort. Null if it is not laid
 * out there: hidden, or the row is not positioned.
 */
function within(element: HTMLElement, track: HTMLElement) {
  let x = 0;
  let y = 0;
  let at: Element | null = element;
  while (at && at !== track) {
    if (!(at instanceof HTMLElement)) return null;
    x += at.offsetLeft;
    y += at.offsetTop;
    at = at.offsetParent;
  }
  if (at !== track || !element.offsetWidth) return null;
  return { x, y, width: element.offsetWidth, height: element.offsetHeight };
}
