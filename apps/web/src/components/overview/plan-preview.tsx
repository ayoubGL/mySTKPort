"use client";

import {
  ArrowRight,
  Banknote,
  Plus,
  Split,
  Sprout,
  Wallet,
} from "lucide-react";
import Link from "next/link";

import { HealthBadge } from "@/components/common/health-badge";
import { Money } from "@/components/common/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage, type Suggestion } from "@/lib/api";
import { actionLabel, parseNumber } from "@/lib/utils";

const actionIcons = {
  ADD: Plus,
  OPEN: Sprout,
  SPLIT: Split,
  HOLD_CASH: Wallet,
  BUY_CORE: Banknote,
};

export function PlanPreview({
  plan,
  isPending,
  error,
  onRetry,
}: {
  plan?: Suggestion;
  isPending: boolean;
  error: Error | null;
  onRetry?: () => void;
}) {
  const recommendation = plan?.recommended;
  const allocation = recommendation?.allocations[0];
  const Icon = recommendation
    ? actionIcons[recommendation.action as keyof typeof actionIcons] ?? Wallet
    : Wallet;
  const deployed =
    recommendation && parseNumber(plan?.budget_nok)
      ? Math.min(
          1,
          parseNumber(recommendation.gross_nok) / Math.max(1, parseNumber(plan?.budget_nok)),
        )
      : 0;

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-card border border-border bg-card shadow-soft">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-accent-soft/80 via-accent-soft/20 to-transparent"
        aria-hidden
      />
      <div className="relative flex items-center justify-between px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="eyebrow flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-accent" />
          This month
        </div>
        <span className="text-[10.5px] text-muted">
          Budget{" "}
          {plan ? <Money value={plan.budget_nok} decimals={0} className="font-medium text-foreground-soft" /> : "—"}
        </span>
      </div>

      {isPending ? (
        <div className="relative flex flex-1 flex-col px-5 pt-7 sm:px-6">
          <Skeleton className="size-10 rounded-2xl" />
          <Skeleton className="mt-4 h-6 w-3/4" />
          <Skeleton className="mt-2 h-3 w-full" />
          <Skeleton className="mt-1.5 h-3 w-2/3" />
          <Skeleton className="mt-auto h-14 w-full" />
        </div>
      ) : error ? (
        <div className="relative flex flex-1 flex-col justify-center px-5 py-8 sm:px-6">
          <p className="text-[13px] font-medium text-foreground">Plan unavailable</p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{errorMessage(error)}</p>
          {onRetry ? (
            <Button variant="secondary" size="sm" onClick={onRetry} className="mt-4 self-start">
              Try again
            </Button>
          ) : null}
        </div>
      ) : recommendation ? (
        <div className="relative flex flex-1 flex-col px-5 pt-6 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <span className="flex size-10 items-center justify-center rounded-2xl border border-accent/15 bg-card text-accent shadow-sm">
              <Icon className="size-[18px]" strokeWidth={1.8} />
            </span>
            <div className="flex items-center gap-1.5">
              {plan.followed !== "UNKNOWN" ? (
                <Badge variant={plan.followed === "YES" ? "healthy" : "neutral"}>
                  {plan.followed === "YES"
                    ? "Marked done"
                    : plan.followed === "NO"
                      ? "Skipped"
                      : "Something else"}
                </Badge>
              ) : (
                <Badge variant="outline">{actionLabel(recommendation.action)}</Badge>
              )}
            </div>
          </div>

          <h2 className="mt-4 text-[20px] font-semibold leading-[1.18] tracking-[-0.035em] text-foreground">
            {recommendation.title}
          </h2>
          <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-muted">
            {recommendation.summary}
          </p>

          {allocation ? (
            <div className="mt-4 rounded-2xl border border-border bg-surface/65 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-semibold tracking-[-0.01em] text-foreground">
                      {allocation.ticker}
                    </span>
                    <HealthBadge
                      status={allocation.health_status}
                      compact
                      className="scale-90 origin-left"
                    />
                  </div>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted">{allocation.name}</p>
                </div>
                <div className="text-right">
                  <div className="text-[12.5px] font-semibold text-foreground">
                    <Money value={allocation.gross_nok} />
                  </div>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {allocation.shares} share{allocation.shares === 1 ? "" : "s"} ·{" "}
                    {recommendation.fee_drag &&
                    parseNumber(recommendation.fee_drag) > 0 ? (
                      <>fee {parseNumber(recommendation.fee_drag) * 100}%</>
                    ) : (
                      <>no fee</>
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-foreground/8">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-700"
                  style={{ width: `${Math.round(deployed * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-border bg-surface/65 px-3.5 py-3">
              <div className="flex items-center gap-2 text-[11.5px] text-foreground-soft">
                <Wallet className="size-3.5 text-muted" />
                Keep the full budget ready for next month.
              </div>
            </div>
          )}

          <div className="mt-auto flex items-center justify-between gap-3 pt-5">
            <span className="text-[10px] text-muted-2">
              {plan.alternatives.length} alternative{plan.alternatives.length === 1 ? "" : "s"} weighed
            </span>
            <Button asChild size="sm" className="group">
              <Link href="/plan">
                Open plan
                <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
