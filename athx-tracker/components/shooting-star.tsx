"use client";

import { useEffect } from "react";
import { Star } from "lucide-react";

/** The flight in globals.css, and a little after it, before it is taken away. */
const FLIGHT_MS = 1_600;

/**
 * A star across the screen, once, when the other of you has set a best. It
 * takes no clicks and is hidden from screen readers: the popup says it. With
 * reduced motion it is not drawn at all.
 */
export function ShootingStar({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, FLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  return (
    <div aria-hidden="true" data-shooting-star className="athx-star-flight">
      <span className="athx-star-tail" />
      <Star className="athx-star" fill="currentColor" strokeWidth={1} />
    </div>
  );
}
