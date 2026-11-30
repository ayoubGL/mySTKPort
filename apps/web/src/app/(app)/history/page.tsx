"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Camera,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Database,
  FileClock,
  History as HistoryIcon,
  Info,
  MessageCircle,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ErrorState } from "@/components/common/error-state";
import { Money, Percent } from "@/components/common/money";
import { HistoryValueChart } from "@/components/history/history-chart";
import { JournalPanel, PinnedFactsPanel } from "@/components/history/record-panels";
import { SuggestionScorecard } from "@/components/history/scorecard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type HistoryOverview, type HistorySnapshot } from "@/lib/api";
import { cn, formatDate, formatNumber, parseDate, parseNumber } from "@/lib/utils";

function HistorySkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-20" />
        <Skeleton className="mt-3 h-9 w-80 max-w-full" />
        <Skeleton className="mt-3 h-3 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[112px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[380px] rounded-card xl:col-span-8" />
        <Skeleton className="h-[380px] rounded-card xl:col-span-4" />
      </div>
      <Skeleton className="h-[220px] rounded-card" />
      <Skeleton className="h-[320px] rounded-card" />
    </div>
  );
}

function closestIndex(snapshots: HistorySnapshot[], date: string): number {
  if (!snapshots.length) return 0;
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  snapshots.forEach((snapshot, index) => {
    const current = Math.abs(
      parseDate(snapshot.as_of.slice(0, 10)).getTime() - parseDate(date).getTime(),
    );
    if (current < distance) {
      distance = current;
      best = index;
    }
  });
  return best;
}

function StatCard({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  detail: React.ReactNode;
  icon: React.ReactNode;
  tone?: "positive" | "negative";
}) {
  return (
    <div className="rounded-card border border-border bg-card p-4 shadow-soft">
      <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
        <span className="text-muted [&_svg]:size-3">{icon}</span>
        {label}
      </div>
      <div
        className={cn(
          "mt-2.5 text-[21px] font-semibold tracking-[-0.03em] text-foreground",
          tone === "positive" && "text-healthy",
          tone === "negative" && "text-danger",
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 text-[9.5px] leading-relaxed text-muted">{detail}</div>
    </div>
  );
}

function HealthMini({ snapshot }: { snapshot: HistorySnapshot }) {
  const counts = snapshot.health_counts;
  return (
    <span className="inline-flex items-center gap-1.5 text-[8.5px] text-muted-2">
      <span className="inline-flex items-center gap-1">
        <span className="size-1.5 rounded-full bg-healthy" /> {counts.healthy}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="size-1.5 rounded-full bg-watch" /> {counts.watch}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="size-1.5 rounded-full bg-danger" /> {counts.red_flag}
      </span>
    </span>
  );
}

function SnapshotExplorer({
  snapshots,
  selectedDate,
  onSelect,
}: {
  snapshots: HistorySnapshot[];
  selectedDate: string | null;
  onSelect: (date: string) => void;
}) {
  const ordered = useMemo(() => [...snapshots].reverse(), [snapshots]);
  if (!ordered.length) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-[10.5px] leading-relaxed text-muted">
        Snapshots appear after your first import or trade.
      </div>
    );
  }
  return (
    <div className="max-h-[310px] space-y-1.5 overflow-y-auto pr-1">
      {ordered.map((snapshot) => {
        const date = snapshot.as_of.slice(0, 10);
        const active = date === selectedDate;
        const positive = parseNumber(snapshot.change_nok) >= 0;
        return (
          <button
            key={snapshot.id}
            type="button"
            onClick={() => onSelect(date)}
            className={cn(
              "focus-ring w-full rounded-xl border px-3 py-2.5 text-left transition-colors",
              active
                ? "border-accent/25 bg-accent-soft/65"
                : "border-transparent bg-surface/35 hover:border-border hover:bg-surface/70",
            )}
          >
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-lg text-[8.5px] font-semibold",
                  snapshot.kind === "MONTHLY"
                    ? "bg-card text-muted shadow-sm"
                    : "bg-gold-soft text-gold",
                )}
              >
                {snapshot.kind === "MONTHLY" ? (
                  new Intl.DateTimeFormat("en-GB", { month: "short" })
                    .format(parseDate(date))
                    .slice(0, 3)
                ) : (
                  <Camera className="size-3" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-medium text-foreground">
                    {formatDate(date, { day: "2-digit", month: "short", year: "numeric" })}
                  </span>
                  <span className="numeric text-[10px] font-medium text-foreground-soft">
                    <Money value={snapshot.total_value_nok} decimals={0} />
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
                  <HealthMini snapshot={snapshot} />
                  {snapshot.change_nok !== null ? (
                    <span
                      className={cn(
                        "numeric inline-flex items-center gap-0.5 text-[8.5px]",
                        positive ? "text-healthy" : "text-danger",
                      )}
                    >
                      {positive ? (
                        <ArrowUpRight className="size-2.5" />
                      ) : (
                        <ArrowDownRight className="size-2.5" />
                      )}
                      <Money value={snapshot.change_nok} decimals={0} signed />
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Reconstructed({
  date,
  overview,
  selectedSnapshot,
}: {
  date: string;
  overview: HistoryOverview;
  selectedSnapshot: HistorySnapshot | null;
}) {
  const summaryQuery = useQuery({
    queryKey: ["history", "summary", date],
    queryFn: () => api.historySummary(date),
    staleTime: 20_000,
    retry: 1,
  });
  const latest = overview.snapshots.at(-1);
  const summary = summaryQuery.data?.summary;
  const delta =
    summary && latest
      ? parseNumber(summary.total_value_nok) - parseNumber(latest.total_value_nok)
      : null;
  const deltaPct =
    delta !== null && latest && parseNumber(latest.total_value_nok) > 0
      ? delta / parseNumber(latest.total_value_nok)
      : null;
  const nearest = summaryQuery.data?.nearest_snapshot;
  const requestedMatchesSnapshot = Boolean(
    nearest && nearest.as_of.slice(0, 10) === date,
  );

  return (
    <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Clock3 className="size-3.5 text-accent" />
            <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
              Reconstructed at {formatDate(date, { day: "numeric", month: "long", year: "numeric" })}
            </h2>
            <Badge variant="info" className="px-1.5 py-0.5 text-[8px]">
              Time travel
            </Badge>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">
            Rebuilt from recorded transactions, prices and FX at that date. Not a statement of the
            actual broker balance.
          </p>
        </div>
        <span className="text-[9px] text-muted-2">
          {requestedMatchesSnapshot
            ? "A recorded snapshot exists for this date"
            : "Reconstructed; no exact snapshot"}
        </span>
      </div>

      {summaryQuery.isLoading ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : summaryQuery.isError ? (
        <div className="mt-4">
          <ErrorState
            error={summaryQuery.error}
            onRetry={() => void summaryQuery.refetch()}
            compact
          />
        </div>
      ) : summary ? (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-border/75 bg-surface/40 px-3.5 py-3">
              <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Total value</div>
              <div className="numeric mt-1 text-[18px] font-semibold tracking-[-0.03em] text-foreground">
                <Money value={summary.total_value_nok} decimals={0} />
              </div>
              <div className="mt-1 text-[9px] text-muted">
                {summary.holdings_count} holdings · cash{" "}
                <Money value={summary.cash_nok} decimals={0} />
              </div>
            </div>
            <div className="rounded-xl border border-border/75 bg-surface/40 px-3.5 py-3">
              <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">
                Income run-rate
              </div>
              <div className="numeric mt-1 text-[18px] font-semibold tracking-[-0.03em] text-foreground">
                <Money value={summary.projected_income_nok} decimals={0} />
              </div>
              <div className="mt-1 text-[9px] text-muted">
                TTM <Money value={summary.income_ttm_nok} decimals={0} /> · yield{" "}
                <Percent value={summary.current_yield} decimals={2} />
              </div>
            </div>
            <div className="rounded-xl border border-border/75 bg-surface/40 px-3.5 py-3">
              <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">
                Largest position
              </div>
              <div className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-foreground">
                {summary.largest_ticker ?? "—"}
              </div>
              <div className="mt-1 text-[9px] text-muted">
                <Percent value={summary.largest_weight} decimals={1} /> weight · HHI{" "}
                {formatNumber(summary.hhi, 3)}
              </div>
            </div>
            <div className="rounded-xl border border-border/75 bg-surface/40 px-3.5 py-3">
              <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Health mix</div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <Badge variant="healthy">{summary.health_counts.healthy} healthy</Badge>
                <Badge variant="watch">{summary.health_counts.watch} watch</Badge>
                <Badge variant="danger">{summary.health_counts.red_flag} red</Badge>
              </div>
              <div className="mt-1.5 text-[9px] text-muted">
                {summary.health_counts.insufficient_data} with insufficient data
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-[9.5px]">
            <span className="text-muted">
              Compared with the latest recorded value:{" "}
              {delta !== null ? (
                <span
                  className={cn(
                    "numeric font-medium",
                    delta >= 0 ? "text-healthy" : "text-danger",
                  )}
                >
                  <Money value={delta} decimals={0} signed />
                  {deltaPct !== null ? ` (${(deltaPct * 100).toFixed(1)}%)` : ""}
                </span>
              ) : (
                "unavailable"
              )}
            </span>
            <span className="text-muted-2">Difference includes contributions and withdrawals.</span>
            {nearest ? (
              <span className="ml-auto flex items-center gap-1 text-muted-2">
                <Database className="size-2.5" /> Nearest record{" "}
                {formatDate(nearest.as_of, { day: "numeric", month: "short", year: "numeric" })}
              </span>
            ) : null}
          </div>
          {summary.data_quality.warnings.length ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-watch/20 bg-watch-soft/55 px-3 py-2 text-[9.5px] leading-relaxed text-watch">
              <Info className="mt-0.5 size-3 shrink-0" />
              <span>{summary.data_quality.warnings.join(" ")}</span>
            </div>
          ) : null}
          {selectedSnapshot &&
          selectedSnapshot.new_tickers.length + selectedSnapshot.removed_tickers.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2 text-[9px] text-muted">
              {selectedSnapshot.new_tickers.length ? (
                <span>New since prior snapshot: {selectedSnapshot.new_tickers.join(", ")}.</span>
              ) : null}
              {selectedSnapshot.removed_tickers.length ? (
                <span>Removed: {selectedSnapshot.removed_tickers.join(", ")}.</span>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export default function HistoryPage() {
  const queryClient = useQueryClient();
  const overviewQuery = useQuery({
    queryKey: ["history", "overview"],
    queryFn: () => api.historyOverview(120),
    staleTime: 30_000,
  });
  const [selectedDateState, setSelectedDateState] = useState<string | null>(null);

  const overview = overviewQuery.data;
  const snapshots = overview?.snapshots ?? [];
  const latest = snapshots.at(-1) ?? null;
  const first = snapshots[0] ?? null;
  const latestDate = latest?.as_of.slice(0, 10) ?? null;
  const selectedDate = selectedDateState ?? latestDate;
  const selectedSnapshot =
    snapshots.find((snapshot) => snapshot.as_of.slice(0, 10) === selectedDate) ?? null;
  const selectedIndex = selectedDate ? closestIndex(snapshots, selectedDate) : 0;

  const availableOutcomes = overview?.scorecard.reduce(
    (count, item) =>
      count + item.periods.filter((period) => period.status === "AVAILABLE").length,
    0,
  );
  const totalOutcomes = overview?.scorecard.reduce(
    (count, item) => count + item.periods.length,
    0,
  );
  const change =
    first && latest
      ? parseNumber(latest.total_value_nok) - parseNumber(first.total_value_nok)
      : 0;
  const changePct =
    first && parseNumber(first.total_value_nok) > 0
      ? change / parseNumber(first.total_value_nok)
      : null;
  const monthsSpanned =
    first && latest
      ? Math.max(
          1,
          Math.round(
            (parseDate(latest.as_of).getTime() - parseDate(first.as_of).getTime()) /
              (86_400_000 * 30.4375),
          ),
        )
      : 0;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["history", "overview"] });
  }

  if (overviewQuery.isPending) return <HistorySkeleton />;
  if (overviewQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="History"
          title="The record, not the story."
          description="History could not be loaded."
        />
        <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
      </div>
    );
  }
  if (!overview) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <HistoryIcon className="size-3" /> Record &amp; review
          </span>
        }
        title="The record, not the story."
        description="Rewind the portfolio, inspect what changed, and score past plans honestly. History is reconstructed from local records; outcomes are not forecasts."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href="/assistant?context=history">
                <MessageCircle /> Review with assistant
              </Link>
            </Button>
            <Button asChild>
              <Link href="/import">
                <ReceiptText /> Import statement
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="History span"
          icon={<CalendarClock />}
          value={first ? `${monthsSpanned} months` : "—"}
          detail={
            first && latest
              ? `${formatDate(first.as_of, { month: "short", year: "numeric" })} → ${formatDate(
                  latest.as_of,
                  { month: "short", year: "numeric" },
                )} · ${snapshots.length} snapshots`
              : "No snapshots recorded yet"
          }
        />
        <StatCard
          label="Latest recorded value"
          icon={<ChartNoAxesCombined />}
          value={latest ? <Money value={latest.total_value_nok} decimals={0} /> : "—"}
          detail={
            latest ? (
              <>
                Recorded {formatDate(latest.as_of, { day: "numeric", month: "short" })} ·{" "}
                {latest.holdings_count} holdings
              </>
            ) : (
              "Import or add a transaction"
            )
          }
        />
        <StatCard
          label="Recorded change"
          icon={change >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}
          tone={change >= 0 ? "positive" : "negative"}
          value={
            first && latest ? (
              <span className="inline-flex items-baseline gap-2">
                <Money value={change} decimals={0} signed />
                {changePct !== null ? (
                  <span className="text-[11px] font-medium opacity-80">
                    <Percent value={changePct} decimals={1} signed />
                  </span>
                ) : null}
              </span>
            ) : (
              "—"
            )
          }
          detail="Includes contributions and withdrawals; not a return."
        />
        <StatCard
          label="Outcome checks"
          icon={<ShieldCheck />}
          value={totalOutcomes ? `${availableOutcomes}/${totalOutcomes}` : "—"}
          detail={`${overview.scorecard.length} recorded plan${
            overview.scorecard.length === 1 ? "" : "s"
          } · 3 / 6 / 12-month windows`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5 xl:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <ChartNoAxesCombined className="size-3.5 text-accent" />
                <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                  Recorded value
                </h2>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-muted">
                Each point is a stored snapshot. Click one to open that moment.
              </p>
            </div>
            <Badge variant="neutral">{snapshots.length} points</Badge>
          </div>
          <div className="mt-3">
            <HistoryValueChart
              snapshots={snapshots}
              selectedDate={selectedDate}
              onSelectDate={(date) => setSelectedDateState(date)}
            />
          </div>
        </section>

        <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5 xl:col-span-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Camera className="size-3.5 text-accent" />
                <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                  Snapshot explorer
                </h2>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-muted">
                Newest first. Trade events are marked separately from month-end records.
              </p>
            </div>
            {selectedDateState ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[9px]"
                onClick={() => setSelectedDateState(null)}
              >
                <RotateCcw /> Latest
              </Button>
            ) : null}
          </div>
          <div className="mt-3">
            <SnapshotExplorer
              snapshots={snapshots}
              selectedDate={selectedDate}
              onSelect={(date) => setSelectedDateState(date)}
            />
          </div>
        </section>
      </div>

      {selectedDate ? (
        <>
          <div className="rounded-card border border-border bg-card p-3 shadow-soft sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <label
                  htmlFor="travel-date"
                  className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2"
                >
                  Rewind to any date
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    id="travel-date"
                    type="date"
                    value={selectedDate}
                    min={first?.as_of.slice(0, 10)}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(event) => {
                      if (event.target.value) setSelectedDateState(event.target.value);
                    }}
                    className="h-8.5 w-[150px] rounded-full text-[11px]"
                  />
                  <span className="text-[9px] text-muted-2">
                    or slide across recorded points
                  </span>
                </div>
              </div>
              <div className="flex-1 px-1">
                <label htmlFor="travel-slider" className="sr-only">
                  Choose a recorded snapshot
                </label>
                <input
                  id="travel-slider"
                  type="range"
                  min={0}
                  max={Math.max(0, snapshots.length - 1)}
                  value={selectedIndex}
                  onChange={(event) => {
                    const snapshot = snapshots[Number(event.target.value)];
                    if (snapshot) setSelectedDateState(snapshot.as_of.slice(0, 10));
                  }}
                  disabled={snapshots.length < 2}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-[var(--accent)] disabled:cursor-not-allowed"
                  aria-valuetext={
                    snapshots[selectedIndex]
                      ? formatDate(snapshots[selectedIndex]?.as_of ?? "", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })
                      : undefined
                  }
                />
                <div className="mt-1.5 flex justify-between text-[8.5px] text-muted-2">
                  <span>
                    {first ? formatDate(first.as_of, { month: "short", year: "numeric" }) : ""}
                  </span>
                  <span>{snapshots.length} snapshots</span>
                  <span>
                    {latest ? formatDate(latest.as_of, { month: "short", year: "numeric" }) : ""}
                  </span>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 self-end text-[10px] sm:self-center"
                onClick={() => setSelectedDateState(latestDate)}
              >
                Back to latest <ChevronRight />
              </Button>
            </div>
          </div>
          <Reconstructed
            date={selectedDate}
            overview={overview}
            selectedSnapshot={selectedSnapshot}
          />
        </>
      ) : null}

      <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="size-3.5 text-accent" />
              <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                Outcome scorecard
              </h2>
              <Badge variant="neutral" className="px-1.5 py-0.5 text-[8px]">
                Hypothetical
              </Badge>
            </div>
            <p className="mt-1 max-w-2xl text-[10px] leading-relaxed text-muted">
              What happened after each dated plan compared with cash and your benchmark. The score
              is a record, not a forecast, and does not claim credit for your actual behaviour.
            </p>
          </div>
          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-[9.5px]">
            <Link href="/assistant?context=history">
              <MessageCircle /> Ask about outcomes
            </Link>
          </Button>
        </div>
        <div className="mt-4">
          <SuggestionScorecard items={overview.scorecard} />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <JournalPanel entries={overview.journal} onChanged={refresh} />
        <PinnedFactsPanel facts={overview.pinned_facts} onChanged={refresh} />
      </div>

      <section className="rounded-card border border-border bg-card p-4 shadow-soft sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileClock className="size-3.5 text-accent" />
              <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                Import history
              </h2>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-muted">
              Committed statements and the rows they added. Import previews are not history.
            </p>
          </div>
          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-[9.5px]">
            <Link href="/import">
              Open import <ChevronRight />
            </Link>
          </Button>
        </div>
        <div className="mt-3">
          {overview.imports.length ? (
            <div className="divide-y divide-border rounded-xl border border-border">
              {overview.imports.slice(0, 6).map((batch) => (
                <div key={batch.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-lg",
                      batch.status === "COMMITTED" || batch.status === "IMPORTED"
                        ? "bg-healthy-soft text-healthy"
                        : batch.status === "UNDONE"
                          ? "bg-surface text-muted-2"
                          : "bg-watch-soft text-watch",
                    )}
                  >
                    {batch.status === "UNDONE" ? (
                      <RotateCcw className="size-3.5" />
                    ) : (
                      <CheckCircle2 className="size-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[11px] font-medium text-foreground">
                        {batch.filename}
                      </span>
                      <Badge
                        variant={
                          batch.status === "COMMITTED" || batch.status === "IMPORTED"
                            ? "healthy"
                            : batch.status === "UNDONE"
                              ? "neutral"
                              : "watch"
                        }
                        className="px-1.5 py-0.5 text-[8px]"
                      >
                        {batch.status.toLowerCase()}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[9px] text-muted">
                      {formatDate(batch.imported_at ?? batch.created_at, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {batch.imported_count} imported · {batch.skipped_count} skipped
                    </p>
                  </div>
                  <span className="font-mono text-[8.5px] text-muted-2">
                    {batch.sha256.slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-surface/30 px-4 py-6 text-center text-[10.5px] text-muted">
              No committed imports yet. Manual transactions still appear in snapshots.
            </div>
          )}
        </div>
      </section>

      <div className="rounded-card border border-border bg-surface/35 px-4 py-3 text-[9px] leading-relaxed text-muted-2">
        <span className="font-semibold uppercase tracking-[0.08em] text-muted">Method note · </span>
        {overview.notes.join(" ")} No missing monthly snapshots are interpolated. A plan outcome is
        scored only when its time window has elapsed and local prices exist.
      </div>
    </div>
  );
}
