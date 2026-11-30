"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Clock3,
  HelpCircle,
  Minus,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";

import { Money, Percent } from "@/components/common/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import type { HistoryOutcomePeriod, HistoryScorecard } from "@/lib/api";
import { cn, formatDate, parseNumber } from "@/lib/utils";

const FOLLOWED: Record<
  string,
  { label: string; variant: "healthy" | "watch" | "info" | "neutral"; icon: typeof CheckCircle2 }
> = {
  YES: { label: "Followed", variant: "healthy", icon: CheckCircle2 },
  PARTIAL: { label: "Partly followed", variant: "info", icon: CircleDashed },
  NO: { label: "Not followed", variant: "watch", icon: Minus },
  UNKNOWN: { label: "Not logged", variant: "neutral", icon: HelpCircle },
};

function signedTone(value: string | null | undefined) {
  if (value === null || value === undefined) return "text-muted";
  const amount = parseNumber(value);
  if (amount > 0.0000001) return "text-healthy";
  if (amount < -0.0000001) return "text-danger";
  return "text-muted";
}

function PeriodCell({ period }: { period: HistoryOutcomePeriod }) {
  const available = period.status === "AVAILABLE";
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border p-3.5",
        available
          ? "border-border bg-surface/45"
          : "border-dashed border-border bg-surface/20",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
          {period.months} months
        </span>
        {period.status === "PENDING" ? (
          <Clock3 className="size-3 text-muted-2" />
        ) : period.status === "INSUFFICIENT_DATA" ? (
          <ShieldAlert className="size-3 text-watch" />
        ) : parseNumber(period.excess_return_pct) >= 0 ? (
          <ArrowUpRight className="size-3.5 text-healthy" />
        ) : (
          <ArrowDownRight className="size-3.5 text-danger" />
        )}
      </div>

      {available ? (
        <>
          <div className="mt-2.5 flex items-baseline gap-1">
            <span
              className={cn(
                "numeric text-[22px] font-semibold leading-none tracking-[-0.03em]",
                signedTone(period.basket_return_pct),
              )}
            >
              <Percent value={period.basket_return_pct} decimals={2} signed />
            </span>
            <span className="text-[9px] text-muted-2">basket</span>
          </div>
          <div className="mt-2 space-y-1 border-t border-border/70 pt-2 text-[9.5px]">
            {period.benchmark_return_pct !== null && period.benchmark_ticker ? (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-muted">{period.benchmark_ticker} benchmark</span>
                <span className={cn("numeric font-medium", signedTone(period.benchmark_return_pct))}>
                  <Percent value={period.benchmark_return_pct} decimals={2} signed />
                </span>
              </div>
            ) : (
              <div className="text-muted-2">No benchmark comparison</div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">vs cash (0%)</span>
              <span
                className={cn("numeric font-medium", signedTone(period.basket_return_pct))}
              >
                <Percent value={period.basket_return_pct} decimals={2} signed />
              </span>
            </div>
            {period.excess_return_pct !== null ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Excess vs benchmark</span>
                <span
                  className={cn("numeric font-semibold", signedTone(period.excess_return_pct))}
                >
                  <Percent value={period.excess_return_pct} decimals={2} signed />
                </span>
              </div>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[8.5px] text-muted-2">
            <span>Invested <Money value={period.invested_nok} decimals={0} /></span>
            <span aria-hidden>·</span>
            <span>Value <Money value={period.basket_value_nok} decimals={0} /></span>
            {period.dividends_nok && parseNumber(period.dividends_nok) > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span>Divs <Money value={period.dividends_nok} decimals={0} /></span>
              </>
            ) : null}
          </div>
          <p className="mt-1.5 text-[8px] text-muted-2">
            Target {formatDate(period.target_date, { day: "numeric", month: "short", year: "numeric" })}
            {period.prices_as_of
              ? ` · priced ${formatDate(period.prices_as_of, { day: "numeric", month: "short" })}`
              : ""}
            {period.data_gap_days && period.data_gap_days > 7
              ? ` · ${period.data_gap_days}d gap`
              : ""}
          </p>
        </>
      ) : period.status === "PENDING" ? (
        <>
          <p className="mt-2.5 text-[12px] font-medium text-foreground-soft">Window still open</p>
          <p className="mt-1 text-[9.5px] leading-relaxed text-muted">
            Outcome check on{" "}
            {formatDate(period.target_date, { day: "numeric", month: "short", year: "numeric" })}.
            The scorecard does not forecast it.
          </p>
        </>
      ) : (
        <>
          <p className="mt-2.5 text-[12px] font-medium text-foreground-soft">Not enough data</p>
          <p className="mt-1 text-[9.5px] leading-relaxed text-muted">
            {period.note || "Missing price or allocation data for this window."}
          </p>
        </>
      )}
    </div>
  );
}

export function SuggestionScorecard({ items }: { items: HistoryScorecard[] }) {
  if (!items.length) {
    return (
      <div className="rounded-card border border-dashed border-border-strong/80 bg-surface/45 px-6 py-10 text-center">
        <Clock3 className="mx-auto size-5 text-muted-2" />
        <h3 className="mt-3 text-[13.5px] font-semibold text-foreground">No suggestions logged yet</h3>
        <p className="mx-auto mt-1.5 max-w-md text-[11px] leading-relaxed text-muted">
          Generate and follow a monthly plan to start a decision record. Outcome cells appear after
          3, 6 and 12 months and are measured against cash and your configured benchmark.
        </p>
        <Button asChild variant="secondary" size="sm" className="mt-4">
          <Link href="/plan">Open this month&apos;s plan</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const followed = FOLLOWED[item.followed] ?? FOLLOWED.UNKNOWN!;
        const FollowedIcon = followed.icon;
        const available = item.periods.filter((period) => period.status === "AVAILABLE");
        const latest = available.at(-1);
        const hasComparison = latest?.excess_return_pct !== null && latest?.excess_return_pct !== undefined;
        const onTrack = hasComparison && parseNumber(latest?.excess_return_pct) > 0;

        return (
          <article
            key={item.suggestion_id}
            className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="numeric text-[9px] font-medium uppercase tracking-[0.08em] text-muted-2">
                    {formatDate(item.created_at, {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                  <Badge variant={followed.variant} className="px-1.5 py-0.5 text-[8.5px]">
                    <FollowedIcon /> {followed.label}
                  </Badge>
                  {hasComparison ? (
                    <Badge
                      variant={onTrack ? "healthy" : "watch"}
                      className="px-1.5 py-0.5 text-[8.5px]"
                    >
                      {onTrack ? "Ahead of benchmark" : "Behind benchmark"}
                    </Badge>
                  ) : null}
                </div>
                <h3 className="mt-1.5 text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                  {item.title}
                </h3>
                <p className="mt-0.5 text-[9.5px] text-muted">
                  {item.primary_ticker ? `${item.primary_ticker} · ` : ""}
                  <Money value={item.budget_nok} decimals={0} /> budget
                  {item.followed_at
                    ? ` · decision logged ${formatDate(item.followed_at, {
                        day: "numeric",
                        month: "short",
                      })}`
                    : ""}
                </p>
              </div>
              <Tooltip content={item.note}>
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-1 text-[8.5px] text-muted">
                  <HelpCircle className="size-2.5" /> Hypothetical
                </span>
              </Tooltip>
            </div>

            <div className="mt-3.5 grid gap-2 md:grid-cols-3">
              {item.periods.map((period) => (
                <PeriodCell key={period.months} period={period} />
              ))}
            </div>
            <p className="mt-2.5 flex items-start gap-1.5 text-[8.5px] leading-relaxed text-muted-2">
              <ShieldAlert className="mt-0.5 size-2.5 shrink-0" />
              Price plus gross recorded dividends, no reinvestment or tax. Fees are included in the
              simulated purchase cost. This is a record of what happened, not a forecast.
            </p>
          </article>
        );
      })}
    </div>
  );
}
