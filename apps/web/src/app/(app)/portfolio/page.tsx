"use client";

import {
  ArrowUpRight,
  Database,
  FileUp,
  Info,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";

import { FadeIn } from "@/components/common/fade-in";
import { ErrorState } from "@/components/common/error-state";
import { Money, Percent } from "@/components/common/money";
import { AllocationExplorer } from "@/components/portfolio/allocation-explorer";
import { HoldingsTable } from "@/components/portfolio/holdings-table";
import { AddTransactionDialog } from "@/components/portfolio/manual-transaction-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { usePortfolioSummary, useSettings } from "@/hooks/use-app-data";
import { formatPercent, parseNumber } from "@/lib/utils";

function Metric({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub: React.ReactNode;
}) {
  return (
    <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
      <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted">
        {label}
      </div>
      <div className="mt-2.5 text-[22px] font-semibold leading-none tracking-[-0.04em] text-foreground sm:text-[24px]">
        {value}
      </div>
      <div className="mt-2.5 text-[10.5px] text-muted">{sub}</div>
    </div>
  );
}

function PortfolioSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-20" />
        <Skeleton className="mt-3 h-9 w-72" />
        <Skeleton className="mt-3 h-3 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[130px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[430px] rounded-card xl:col-span-7" />
        <Skeleton className="h-[430px] rounded-card xl:col-span-5" />
      </div>
      <Skeleton className="h-[480px] rounded-card" />
    </div>
  );
}

export default function PortfolioPage() {
  const summaryQuery = usePortfolioSummary();
  const settingsQuery = useSettings();

  if (summaryQuery.isPending) return <PortfolioSkeleton />;
  if (summaryQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Portfolio"
          title="What you own"
          description="The portfolio view could not be loaded."
        />
        <ErrorState error={summaryQuery.error} onRetry={() => void summaryQuery.refetch()} />
      </div>
    );
  }

  const summary = summaryQuery.data;
  const settings = settingsQuery.data;
  const maxStock = parseNumber(settings?.constraints?.max_stock_weight ?? "0.35");
  const maxSector = parseNumber(settings?.constraints?.max_sector_weight ?? "0.5");
  const topSector = Object.entries(summary.sector_weights).sort(
    (a, b) => parseNumber(b[1]) - parseNumber(a[1]),
  )[0];

  return (
    <div>
      <PageHeader
        eyebrow="Portfolio"
        title="What you own"
        description="Every position, its economics, and the concentrations worth noticing. Open a holding for the full dividend-health breakdown."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href="/import">
                <FileUp /> Import
              </Link>
            </Button>
            <AddTransactionDialog />
          </>
        }
      />

      {summary.holdings.length === 0 ? (
        <div className="surface-card mt-7 px-6 py-16 text-center">
          <h2 className="font-display text-[26px] tracking-[-0.02em] text-foreground">
            No holdings yet.
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-muted">
            Import your broker history or add the first transaction. Your portfolio will appear
            here with allocation and dividend-health analysis.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button asChild>
              <Link href="/import">Import portfolio</Link>
            </Button>
            <AddTransactionDialog trigger={<Button variant="secondary">Add manually</Button>} />
          </div>
        </div>
      ) : (
        <>
          <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric
              label="Total value"
              value={<Money value={summary.total_value_nok} decimals={0} animate />}
              sub={
                <>
                  Includes{" "}
                  <Money
                    value={summary.cash_nok}
                    decimals={0}
                    className="font-medium text-foreground-soft"
                  />{" "}
                  cash
                </>
              }
            />
            <Metric
              label="Unrealized gain"
              value={
                <Money
                  value={summary.unrealized_pl_nok}
                  decimals={0}
                  signed
                  className={
                    parseNumber(summary.unrealized_pl_nok) >= 0 ? "text-healthy" : "text-danger"
                  }
                />
              }
              sub={
                <>
                  <Percent value={summary.unrealized_pct} signed /> on cost basis{" "}
                  <Money value={summary.cost_basis_nok} decimals={0} />
                </>
              }
            />
            <Metric
              label="Income · TTM"
              value={<Money value={summary.income_ttm_nok} decimals={0} animate />}
              sub={
                <>
                  Projected{" "}
                  <Money
                    value={summary.projected_income_nok}
                    decimals={0}
                    className="font-medium text-foreground-soft"
                  />{" "}
                  · yield on cost <Percent value={summary.yield_on_cost} />
                </>
              }
            />
            <Metric
              label="Largest position"
              value={<Percent value={summary.largest_weight} />}
              sub={
                <>
                  <span className="font-medium text-foreground-soft">
                    {summary.largest_ticker ?? "—"}
                  </span>{" "}
                  · {summary.holdings_count} positions
                </>
              }
            />
          </div>

          <div className="mt-3 grid items-stretch gap-3 xl:grid-cols-12 xl:gap-4">
            <FadeIn delay={0.04} className="xl:col-span-7">
              <AllocationExplorer summary={summary} />
            </FadeIn>
            <FadeIn delay={0.08} className="xl:col-span-5">
              <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                      Guardrails
                    </h2>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Your chosen limits, measured on the current book
                    </p>
                  </div>
                  <ShieldCheck className="size-4 text-muted-2" />
                </div>

                <div className="mt-5 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-muted">Largest single stock</span>
                      <span className="numeric font-medium text-foreground-soft">
                        {formatPercent(summary.largest_weight)} / {formatPercent(maxStock, { decimals: 0 })}
                      </span>
                    </div>
                    <Progress
                      value={parseNumber(summary.largest_weight) / Math.max(0.001, maxStock)}
                      className="mt-2"
                      barClassName={
                        parseNumber(summary.largest_weight) > maxStock ? "bg-danger" : "bg-accent"
                      }
                    />
                    <p className="mt-1.5 text-[9.5px] text-muted-2">
                      {summary.largest_ticker ?? "—"} · hard cap applies to new buys
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-muted">Largest sector</span>
                      <span className="numeric font-medium text-foreground-soft">
                        {formatPercent(topSector ? parseNumber(topSector[1]) : 0)} /{" "}
                        {formatPercent(maxSector, { decimals: 0 })}
                      </span>
                    </div>
                    <Progress
                      value={
                        (topSector ? parseNumber(topSector[1]) : 0) / Math.max(0.001, maxSector)
                      }
                      className="mt-2"
                      barClassName={
                        parseNumber(topSector?.[1]) > maxSector ? "bg-danger" : "bg-watch"
                      }
                    />
                    <p className="mt-1.5 text-[9.5px] text-muted-2">
                      {topSector?.[0] ?? "No sector"} · target maximum {formatPercent(maxSector, { decimals: 0 })}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-border pt-3.5">
                    <div className="rounded-xl bg-surface px-3 py-2.5">
                      <div className="text-[9px] uppercase tracking-[0.1em] text-muted-2">
                        Holding goal
                      </div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="numeric text-[16px] font-semibold text-foreground">
                          {summary.holdings_count}
                        </span>
                        <span className="text-[10px] text-muted">
                          / {settings?.constraints?.min_holdings ?? 8}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-surface px-3 py-2.5">
                      <div className="text-[9px] uppercase tracking-[0.1em] text-muted-2">
                        Red flags
                      </div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="numeric text-[16px] font-semibold text-danger">
                          {summary.health_counts.red_flag}
                        </span>
                        <span className="text-[10px] text-muted">never funded</span>
                      </div>
                    </div>
                  </div>
                </div>

                {summary.concentration_warnings.length || summary.data_quality.warnings.length ? (
                  <div className="mt-4 space-y-2 border-t border-border pt-3.5">
                    {summary.concentration_warnings.slice(0, 2).map((warning) => (
                      <div key={warning} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-muted">
                        <Info className="mt-0.5 size-3 shrink-0 text-watch" />
                        <span>{warning}</span>
                      </div>
                    ))}
                    {summary.data_quality.warnings.slice(0, 1).map((warning) => (
                      <div key={warning} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-muted">
                        <Database className="mt-0.5 size-3 shrink-0 text-info" />
                        <span>{warning}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 border-t border-border pt-3.5 text-[10.5px] text-muted">
                    All concentration guardrails are inside their limits.
                  </p>
                )}

                <div className="mt-auto flex items-center justify-between pt-4">
                  <Badge variant="outline" className="text-[9px]">
                    {summary.active_account?.type ?? "—"} account
                  </Badge>
                  <Link
                    href="/plan"
                    className="focus-ring inline-flex items-center gap-1 rounded-full text-[11px] font-medium text-accent"
                  >
                    See this month&apos;s plan <ArrowUpRight className="size-3" />
                  </Link>
                </div>
              </section>
            </FadeIn>
          </div>

          <FadeIn delay={0.12} className="mt-3">
            <HoldingsTable summary={summary} />
          </FadeIn>

          <div className="mt-4 flex items-center justify-between gap-4 rounded-2xl border border-dashed border-border-strong/70 px-4 py-3 text-[10.5px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="size-3 text-accent" />
              Health scores are explainable heuristics, not credit ratings.
            </span>
            <Link href="/settings#constraints" className="font-medium text-accent hover:underline">
              Edit rules
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
