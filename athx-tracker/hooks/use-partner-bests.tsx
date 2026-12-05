"use client";

import { useCallback, useRef, useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { ShootingStar } from "@/components/shooting-star";
import { api } from "@/lib/client";
import { ATHLETES, type WeightUnit } from "@/lib/domain";
import type { SharedBest } from "@/lib/bests";
import { markAsked, partnerBestLine, partnerNews, readSeen } from "@/lib/partner-bests";

/**
 * A best the other of you set, told when this phone next opens: a star
 * across the screen and a popup at the top, one per athlete. Returns the
 * check, for opening and coming back to the app, and the star to draw.
 */
export function usePartnerBests(unit: WeightUnit) {
  const [star, setStar] = useState(0);
  const starDone = useCallback(() => setStar(0), []);
  const asking = useRef(false);

  const look = useCallback(async () => {
    // Out of sight, the popup would be gone before anyone saw it; the next
    // time the app is opened asks again from the same place.
    if (asking.current || document.visibilityState !== "visible") return;
    asking.current = true;
    try {
      const { since } = readSeen();
      const answer = await api<{ now: string; bests: SharedBest[] }>(
        since ? `/api/bests?since=${encodeURIComponent(since)}` : "/api/bests",
      );
      // Read again: a session saved here while this was asking is this phone's own.
      const news = partnerNews(answer.bests, readSeen().mine);
      markAsked(answer.now);
      for (const { athlete, bests } of news)
        toast(`${ATHLETES[athlete].name} new PR`, {
          id: `partner-best-${athlete}`,
          icon: <Star className="size-4 text-yellow-400" fill="currentColor" />,
          description: (
            <>
              {bests.map((best) => (
                <span key={best.name} className="block">{partnerBestLine(best, unit)}</span>
              ))}
            </>
          ),
          duration: 10_000,
        });
      if (news.length) setStar(Date.now());
    } catch {
      // Offline or signed out: the next visit asks from the same place.
    } finally {
      asking.current = false;
    }
  }, [unit]);

  const overlay = star > 0 ? <ShootingStar key={star} onDone={starDone} /> : null;
  return [look, overlay] as const;
}
