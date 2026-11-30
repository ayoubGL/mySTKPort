"use client";

import { Cable, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api";

export function ErrorState({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className={
        compact
          ? "flex items-center justify-between gap-4 rounded-2xl border border-danger/20 bg-danger-soft/60 px-4 py-3"
          : "surface-card flex flex-col items-center px-6 py-14 text-center"
      }
    >
      <div className={compact ? "flex items-center gap-3 text-left" : "contents"}>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-danger/20 bg-danger-soft text-danger">
          <Cable className="size-4" />
        </div>
        <div className={compact ? "" : "mt-3"}>
          <p className="text-[13px] font-semibold text-foreground">
            {compact ? "Could not load data" : "The numbers could not be loaded"}
          </p>
          <p className="mt-1 max-w-md text-[12px] leading-relaxed text-muted">
            {errorMessage(error)}
          </p>
        </div>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} className={compact ? "" : "mt-5"}>
          <RotateCw />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
