"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CircleAlert,
  Compass,
  LoaderCircle,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FanChart } from "@/components/charts/fan-chart";
import { IncomeScenarioChart } from "@/components/charts/income-scenario-chart";
import { FadeIn } from "@/components/common/fade-in";
import { ErrorState } from "@/components/common/error-state";
import { Money, Percent } from "@/components/common/money";
import { GoalDialog } from "@/components/projections/goal-dialog";
import { WhatIfSandbox } from "@/components/projections/what-if-sandbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { usePortfolioSummary, useWatchlist } from "@/hooks/use-app-data";
import { api } from "@/lib/api";
import type { GoalProjection, IncomeProjection } from "@/lib/api";
import { cn, parseNumber } from "@/lib/utils";

type Applied = {
  horizon?: number;
  monthly?: number;
  low?: number;
  base?: number;
  high?: number;
};

function ProjectionsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-9 w-96 max-w-full" />
        <Skeleton className="mt-3 h-3 w-[34rem] max-w-full" />
      </div>
      <Skeleton className="h-[132px] rounded-card" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[120px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[440px] rounded-card xl:col-span-8" />
        <Skeleton className="h-[440px] rounded-card xl:col-span-4" />
      </div>
      <Skeleton className="h-[420px] rounded-card" />
    </div>
  );
}

function GoalCard({
  projection,
  loadError,
  onRetry,
  hasGoal,
  goalTrigger,
}: {
  projection?: GoalProjection;
  loadError: unknown;
  onRetry: () => void;
  hasGoal: boolean;
  goalTrigger: React.ReactNode;
}) {
  if (!hasGoal) {
    return (
      <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex size-10 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <Target className="size-5" />
        </div>
        <h2 className="mt-4 text-[16px] font-semibold tracking-[-0.025em] text-foreground">
          Set an income goal
        </h2>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Choose a monthly dividend-income target and a year. The app will solve the required
          contribution and show a simulated probability band.
        </p>
        <div className="mt-auto pt-5">{goalTrigger}</div>
      </section>
    );
  }
  if (loadError) {
    return (
      <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
        <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
          Goal tracker
        </h2>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          The goal projection could not be computed. A benchmark with enough history is needed for
          the probability estimate.
        </p>
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/settings#benchmark">Check benchmark</Link>
          </Button>
        </div>
      </section>
    );
  }
  if (!projection) {
    return <Skeleton className="h-[420px] rounded-card" />;
  }
  const probability = projection.probability_of_goal_nok;
  const required = projection.required_monthly_contribution_nok;
  const planned = projection.planned_monthly_contribution_nok;
  const coverage =
    required && parseNumber(required) > 0 ? parseNumber(planned) / parseNumber(required) : 0;
  return (
    <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            <Target className="size-3 text-accent" /> Goal tracker
          </div>
          <h2 className="mt-2 text-[16px] font-semibold tracking-[-0.025em] text-foreground">
            {projection.goal.name}
          </h2>
          <p className="mt-0.5 text-[10.5px] text-muted">
            By {projection.goal.target_year} · {projection.years_to_target} years
          </p>
        </div>
        {goalTrigger}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border bg-surface/50 px-3 py-2.5">
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Target income</div>
          <div className="mt-1 text-[13px] font-semibold text-foreground">
            <Money value={projection.goal.target_monthly_income} decimals={0} />
            <span className="text-[9px] font-normal text-muted"> / mo</span>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface/50 px-3 py-2.5">
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">
            Simulated chance
          </div>
          <div className="mt-1 text-[13px] font-semibold text-foreground">
            {probability !== null && probability !== undefined ? (
              parseNumber(probability) < 0.01 ? (
                "<1%"
              ) : (
                <Percent value={probability} decimals={0} />
              )
            ) : (
              "—"
            )}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted">Planned contribution coverage</span>
          <span className="numeric font-medium text-foreground-soft">
            <Money value={planned} decimals={0} /> /{" "}
            {required ? <Money value={required} decimals={0} /> : "—"}
          </span>
        </div>
        <Progress
          value={Math.min(1, coverage)}
          className="mt-2"
          barClassName={coverage >= 1 ? "bg-healthy" : "bg-watch"}
        />
        <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-2">
          Required contribution is solved from the base dividend-growth scenario. It is not a
          guarantee.
        </p>
      </div>

      <div className="mt-4 space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="text-muted">Target annual income</span>
          <Money value={projection.target_annual_income_nok} decimals={0} className="font-medium" />
        </div>
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="text-muted">Implied capital at today&apos;s yield</span>
          <Money
            value={projection.target_portfolio_value_nok}
            decimals={0}
            className="font-medium"
          />
        </div>
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="text-muted">Planned contribution</span>
          <Money value={planned} decimals={0} className="font-medium" />
        </div>
      </div>

      <p className="mt-auto border-t border-border pt-3 text-[9px] leading-relaxed text-muted-2">
        Probability is the share of seeded paths whose portfolio value reached the implied target
        capital. Scenario, not a forecast.
      </p>
    </section>
  );
}

export default function ProjectionsPage() {
  const [applied, setApplied] = useState<Applied>({});
  const [draftHorizon, setDraftHorizon] = useState("20");
  const [draftMonthly, setDraftMonthly] = useState("1000");
  const [draftLow, setDraftLow] = useState("");
  const [draftBase, setDraftBase] = useState("");
  const [draftHigh, setDraftHigh] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const initialized = useRef(false);
  const summaryQuery = usePortfolioSummary();
  const watchlistQuery = useWatchlist();

  const incomeQuery = useQuery({
    queryKey: ["projections", "income", applied],
    queryFn: () =>
      api.projectionsIncome({
        ...(applied.horizon !== undefined ? { horizon_years: applied.horizon } : {}),
        ...(applied.monthly !== undefined
          ? { monthly_contribution: String(applied.monthly) }
          : {}),
        ...(applied.low !== undefined ? { low_growth: String(applied.low) } : {}),
        ...(applied.base !== undefined ? { base_growth: String(applied.base) } : {}),
        ...(applied.high !== undefined ? { high_growth: String(applied.high) } : {}),
      }),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

  const fanQuery = useQuery({
    queryKey: ["projections", "fan", applied.horizon, applied.monthly],
    queryFn: () =>
      api.projectionsFan({
        ...(applied.horizon !== undefined ? { horizon_years: applied.horizon } : {}),
        ...(applied.monthly !== undefined
          ? { monthly_contribution: String(applied.monthly) }
          : {}),
      }),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    retry: 0,
  });

  const goalsQuery = useQuery({
    queryKey: ["goals"],
    queryFn: api.goals,
    staleTime: 30_000,
  });
  const activeGoal = goalsQuery.data?.find((goal) => goal.active) ?? goalsQuery.data?.[0] ?? null;
  const goalQuery = useQuery({
    queryKey: ["projections", "goal", activeGoal?.id ?? null],
    queryFn: () => api.goalProjection(activeGoal?.id),
    staleTime: 30_000,
    enabled: goalsQuery.isSuccess,
    retry: 0,
  });

  useEffect(() => {
    if (!incomeQuery.data || initialized.current) return;
    const assumptions = incomeQuery.data.assumptions;
    setDraftHorizon(String(assumptions.horizon_years));
    setDraftMonthly(String(parseNumber(assumptions.monthly_contribution_nok)));
    setDraftLow(String((parseNumber(assumptions.low_growth) * 100).toFixed(2)));
    setDraftBase(String((parseNumber(assumptions.base_growth) * 100).toFixed(2)));
    setDraftHigh(String((parseNumber(assumptions.high_growth) * 100).toFixed(2)));
    initialized.current = true;
  }, [incomeQuery.data]);

  const runScenarios = (event: React.FormEvent) => {
    event.preventDefault();
    const horizon = Number(draftHorizon);
    const monthly = Number(draftMonthly);
    const low = Number(draftLow) / 100;
    const base = Number(draftBase) / 100;
    const high = Number(draftHigh) / 100;
    if (!Number.isFinite(horizon) || horizon < 1 || horizon > 30) {
      toast.error("Horizon must be between 1 and 30 years.");
      return;
    }
    if (!Number.isFinite(monthly) || monthly < 0) {
      toast.error("Monthly contribution must be zero or more.");
      return;
    }
    if (!Number.isFinite(low) || !Number.isFinite(base) || !Number.isFinite(high)) {
      toast.error("Growth inputs must be valid percentages.");
      return;
    }
    if (!(low <= base && base <= high)) {
      toast.error("Growth scenarios must be ordered low ≤ base ≤ high.");
      return;
    }
    setApplied({ horizon, monthly, low, base, high });
  };

  if (incomeQuery.isPending && !incomeQuery.data) return <ProjectionsSkeleton />;
  if (incomeQuery.isError && !incomeQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Projections"
          title="Scenarios, not certainties."
          description="The scenario engine could not load. Nothing has been saved."
        />
        <ErrorState error={incomeQuery.error} onRetry={() => void incomeQuery.refetch()} />
      </div>
    );
  }

  const income = incomeQuery.data as IncomeProjection;
  const fan = fanQuery.data;
  const goal = goalQuery.data;
  const baseLast = income.scenarios.base?.reinvested?.at(-1);
  const fanLast = fan?.bands.at(-1);
  const busy = incomeQuery.isFetching || fanQuery.isFetching;
  const targetCapital = goal ? parseNumber(goal.target_portfolio_value_nok) : null;
  const goalTrigger = <GoalDialog goal={activeGoal} />;

  return (
    <div>
      <PageHeader
        eyebrow="Projections"
        title="Scenarios, not certainties."
        description="See how the arithmetic behaves under explicit assumptions. These are ranges and conditional paths — not forecasts, promise of income, or advice."
        actions={
          <>
            <Badge variant="gold" className="hidden sm:inline-flex">
              No price predictions
            </Badge>
            {goalTrigger}
          </>
        }
      />

      <form
        onSubmit={runScenarios}
        className="mt-6 rounded-card border border-border bg-card p-4 shadow-soft sm:p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div>
            <label htmlFor="proj-horizon" className="mb-1 block text-[10px] font-medium text-muted">
              Horizon
            </label>
            <div className="relative">
              <Input
                id="proj-horizon"
                type="number"
                min="1"
                max="30"
                value={draftHorizon}
                onChange={(event) => setDraftHorizon(event.target.value)}
                className="numeric h-9 w-28 pr-12 text-[12px]"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                years
              </span>
            </div>
          </div>
          <div>
            <label htmlFor="proj-monthly" className="mb-1 block text-[10px] font-medium text-muted">
              Monthly contribution
            </label>
            <div className="relative">
              <Input
                id="proj-monthly"
                type="number"
                min="0"
                step="100"
                value={draftMonthly}
                onChange={(event) => setDraftMonthly(event.target.value)}
                className="numeric h-9 w-36 pr-11 text-[12px]"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                NOK
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvanced((value) => !value)}
            className="focus-ring mb-2 inline-flex items-center gap-1.5 self-start rounded-full text-[10.5px] font-medium text-muted hover:text-foreground"
          >
            <SlidersHorizontal className="size-3" />
            {showAdvanced ? "Hide growth assumptions" : "Edit growth assumptions"}
          </button>
          <Button type="submit" className="lg:ml-auto">
            {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            Run scenarios
          </Button>
        </div>
        {showAdvanced ? (
          <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
            {[
              ["Low growth", draftLow, setDraftLow],
              ["Base growth", draftBase, setDraftBase],
              ["High growth", draftHigh, setDraftHigh],
            ].map(([label, value, setter]) => (
              <div key={String(label)}>
                <label
                  htmlFor={`growth-${String(label)}`}
                  className="mb-1 block text-[10px] font-medium text-muted"
                >
                  {String(label)}
                </label>
                <div className="relative">
                  <Input
                    id={`growth-${String(label)}`}
                    type="number"
                    step="0.1"
                    value={String(value)}
                    onChange={(event) =>
                      (setter as React.Dispatch<React.SetStateAction<string>>)(event.target.value)
                    }
                    className="numeric h-9 pr-9 text-[12px]"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                    %
                  </span>
                </div>
              </div>
            ))}
            <p className="text-[9.5px] leading-relaxed text-muted-2 sm:col-span-3">
              Defaults are derived from stored dividend-growth fields/history and capped. Mutual
              fund style assumptions are not predictions.{" "}
              <span className="text-muted">
                {income.assumptions.growth_source}
              </span>
            </p>
          </div>
        ) : null}
      </form>

      <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Monthly income · base</div>
          <Money
            value={baseLast?.monthly_income_nok ?? "0"}
            decimals={0}
            className="mt-2.5 block text-[24px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">
            In {baseLast?.calendar_year ?? "—"} · reinvested
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Cumulative dividends</div>
          <Money
            value={baseLast?.cumulative_dividends_nok ?? "0"}
            decimals={0}
            className="mt-2.5 block text-[24px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">Base growth · reinvested</div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Median portfolio · year {fanLast?.year ?? "—"}</div>
          {fanLast ? (
            <Money
              value={fanLast.p50_nok}
              decimals={0}
              className="mt-2.5 block text-[24px] font-semibold leading-none tracking-[-0.04em] text-foreground"
            />
          ) : (
            <div className="mt-2.5 text-[24px] font-semibold text-muted">—</div>
          )}
          <div className="mt-2.5 text-[10.5px] text-muted">
            {fanLast
              ? `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(
                  parseNumber(fanLast.p10_nok),
                )}–${new Intl.NumberFormat("nb-NO", {
                  maximumFractionDigits: 0,
                }).format(parseNumber(fanLast.p90_nok))} band`
              : "Fan chart unavailable"}
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Goal probability</div>
          <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.04em] text-foreground">
            {goal?.probability_of_goal_nok !== null && goal?.probability_of_goal_nok !== undefined ? (
              parseNumber(goal.probability_of_goal_nok) < 0.01 ? (
                "<1%"
              ) : (
                <Percent value={goal.probability_of_goal_nok} decimals={0} />
              )
            ) : (
              "—"
            )}
          </div>
          <div className="mt-2.5 text-[10.5px] text-muted">
            {goal ? `${goal.goal.target_year} goal · simulation` : "No active goal"}
          </div>
        </div>
      </div>

      <div className="mt-3 grid items-start gap-3 xl:grid-cols-12 xl:gap-4">
        <FadeIn delay={0.04} className="xl:col-span-8">
          <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  A range, not a point.
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Seeded bootstrap of {fan?.return_source ?? "historical"} monthly NOK returns
                </p>
              </div>
              <Badge variant="gold">Scenario · not a forecast</Badge>
            </div>
            {fanQuery.isError ? (
              <div className="mt-5 rounded-2xl border border-watch/15 bg-watch-soft/40 p-4">
                <p className="text-[11px] leading-relaxed text-foreground-soft">
                  The fan chart needs a benchmark with enough cached history. Set a benchmark in
                  Settings, refresh market data, and try again.
                </p>
                <div className="mt-3 flex gap-2">
                  <Button variant="secondary" size="sm" asChild>
                    <Link href="/settings#benchmark">Choose benchmark</Link>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void fanQuery.refetch()}>
                    Retry
                  </Button>
                </div>
              </div>
            ) : fan ? (
              <>
                <div className="mt-4">
                  <FanChart
                    bands={fan.bands}
                    goalValue={targetCapital}
                    height={330}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[10px] text-muted">
                  <span>
                    {fan.simulations.toLocaleString("nb-NO")} paths · seed {fan.seed} ·{" "}
                    {fan.historical_months} months of returns
                  </span>
                  <span>
                    Median year {fanLast?.year}:{" "}
                    <Money
                      value={fanLast?.p50_nok}
                      decimals={0}
                      className="font-medium text-foreground-soft"
                    />
                  </span>
                </div>
                <p className="mt-2 text-[9.5px] leading-relaxed text-muted-2">{fan.note}</p>
              </>
            ) : (
              <Skeleton className="mt-4 h-[330px] rounded-xl" />
            )}
          </section>
        </FadeIn>

        <FadeIn delay={0.08} className="xl:col-span-4">
          <GoalCard
            projection={goal}
            loadError={goalQuery.error}
            onRetry={() => void goalQuery.refetch()}
            hasGoal={Boolean(activeGoal)}
            goalTrigger={goalTrigger}
          />
        </FadeIn>
      </div>

      <div className="mt-3 grid items-start gap-3 xl:grid-cols-12 xl:gap-4">
        <FadeIn delay={0.12} className="xl:col-span-7">
          <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Income paths
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Monthly income under three dividend-growth assumptions
                </p>
              </div>
              <TrendingUp className="size-4 text-muted-2" />
            </div>
            <div className="mt-4">
              <IncomeScenarioChart projection={income} />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[10px] text-muted">
              <span>
                Base growth{" "}
                <Percent value={income.assumptions.base_growth} decimals={1} className="font-medium" />{" "}
                · cap <Percent value={income.assumptions.growth_cap} decimals={0} />
              </span>
              <span>
                Contributions{" "}
                <Money
                  value={income.assumptions.monthly_contribution_nok}
                  decimals={0}
                  className="font-medium"
                />
                /mo
              </span>
            </div>
          </section>
        </FadeIn>

        <FadeIn delay={0.16} className="xl:col-span-5">
          <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  The assumptions matter
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Change one and the scenario moves
                </p>
              </div>
              <CircleAlert className="size-4 text-muted-2" />
            </div>
            <details className="group mt-4">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-border bg-surface/50 px-3 py-2.5 text-[10.5px] font-medium text-foreground-soft">
                Read all assumptions
                <ArrowUpRight className="size-3 transition-transform group-open:rotate-90" />
              </summary>
              <div className="mt-3 space-y-2">
                {[...income.notes, ...(fan?.assumptions ?? [])]
                  .filter((note, index, notes) => notes.indexOf(note) === index)
                  .slice(0, 12)
                  .map((note) => (
                    <div key={note} className="flex items-start gap-2 text-[9.5px] leading-relaxed text-muted">
                      <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-2" />
                      <span>{note}</span>
                    </div>
                  ))}
              </div>
            </details>
            <div className="mt-3 space-y-2 border-t border-border pt-3">
              <AssumptionLine
                label="Initial invested value"
                value={<Money value={income.assumptions.initial_value_nok} decimals={0} />}
              />
              <AssumptionLine
                label="Starting income run-rate"
                value={<Money value={income.assumptions.initial_annual_income_nok} decimals={0} />}
              />
              <AssumptionLine
                label="Horizon"
                value={`${income.assumptions.horizon_years} years`}
              />
              <AssumptionLine label="Start year" value={String(income.assumptions.start_year)} />
            </div>
            <div className="mt-4 rounded-xl border border-gold/15 bg-gold-soft/45 px-3 py-2.5 text-[9.5px] leading-relaxed text-foreground-soft">
              <Compass className="mr-1 inline size-3 text-gold" />
              No individual price targets, no market timing. Contribution, growth and return
              assumptions are yours to change.
            </div>
          </section>
        </FadeIn>
      </div>

      <FadeIn delay={0.2} className="mt-3">
        {summaryQuery.data ? (
          <WhatIfSandbox
            summary={summaryQuery.data}
            watchlist={watchlistQuery.data?.items ?? []}
            baseFan={fan}
            horizon={income.assumptions.horizon_years}
            monthly={parseNumber(income.assumptions.monthly_contribution_nok)}
          />
        ) : (
          <Skeleton className="h-[260px] rounded-card" />
        )}
      </FadeIn>

      <p className={cn("mt-4 text-[9.5px] leading-relaxed text-muted-2")}>
        Scenario based on stated assumptions. Not a forecast or advice. Past returns and dividend
        history can be revised; future outcomes can fall outside these bands. Simulations use a
        fixed seed and are reproducible for the same inputs.
      </p>
    </div>
  );
}

function AssumptionLine({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[10px]">
      <span className="text-muted">{label}</span>
      <span className="numeric font-medium text-foreground-soft">{value}</span>
    </div>
  );
}
