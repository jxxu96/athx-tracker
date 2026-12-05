"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/client";
import type { ReusedFrom } from "@/lib/repeat-meal";

/**
 * Says the figures on the form are a past meal's, reused because it was
 * described in exactly the same words, and offers a fresh estimate instead
 * (`lib/repeat-estimate.ts`).
 */
export function RepeatNotice({
  from,
  today,
  disabled,
  onFresh,
}: {
  from: ReusedFrom;
  today: string;
  disabled: boolean;
  onFresh: () => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3">
      <p className="text-xs text-muted-foreground">
        Described exactly as <span className="font-medium">{from.name}</span>, logged{" "}
        {formatDay(from.day, today).replace(/^(Today|Yesterday)$/, (word) => word.toLowerCase())}: its figures are
        used, and no estimator was asked.
      </p>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onFresh}>
        <RefreshCw />
        Estimate fresh
      </Button>
    </div>
  );
}
