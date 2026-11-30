"use client";

import { ArrowRight, PiggyBank, Sparkles, Target } from "lucide-react";
import Link from "next/link";

import { ErrorState } from "@/components/common/error-state";
import { Money } from "@/components/common/money";
import { AdvisorCard } from "@/components/simple/advisor";
import { ScoreDial, VerdictPill } from "@/components/simple/idea-parts";
import { WealthChart } from "@/components/simple/wealth-chart";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePortfolioSummary } from "@/hooks/use-app-data";
import { useIdeas, useMoney } from "@/lib/simple-api";
import { cn, formatPercent, parseNumber } from "@/lib/utils";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Good night";
  if (hour < 11) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function Change({ value, base }: { value: string; base: number }) {
  const n = parseNumber(value);
  const pct = base > 0 ? n / base : null;
  return (
    <span className={cn("tabular-nums", n >= 0 ? "text-healthy" : "text-danger")}>
      <Money value={n} decimals={0} signed />
      {pct !== null ? ` (${formatPercent(pct, { decimals: 1, signed: true })})` : ""}
    </span>
  );
}

export default function HomePage() {
  const summary = usePortfolioSummary();
  const money = useMoney();
  const ideas = useIdeas();

  if (summary.isLoading || money.isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 rounded-card" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-48 rounded-card" />
          <Skeleton className="h-48 rounded-card" />
        </div>
      </div>
    );
  }
  if (summary.isError) return <ErrorState error={summary.error} onRetry={() => summary.refetch()} />;

  const s = summary.data;
  const m = money.data;
  const pick = ideas.data?.pick ?? null;
  const wealth = m ? parseNumber(m.wealth_now) : parseNumber(s?.total_value_nok);
  const nextGoal = m?.goals.find((g) => g.status === "on_track" || g.status === "behind") ?? null;
  const holdings = s?.holdings ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <p className="text-[12.5px] text-muted">
          {new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(new Date())}
        </p>
        <h1 className="font-display mt-1 text-[34px] leading-[1.05] tracking-[-0.02em] text-foreground sm:text-[40px]">
          {greeting()}.
        </h1>
      </header>

      <AdvisorCard />

      <Card className="relative overflow-hidden p-5 sm:p-7">
        <div className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-mint/15 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="eyebrow">Total wealth</div>
            <div className="mt-2 text-[40px] font-semibold leading-none tabular-nums tracking-[-0.045em] text-foreground sm:text-[52px]">
              <Money value={wealth} decimals={0} animate />
            </div>
            {m && m.months.length > 1 ? (
              <div className="mt-2 text-[13px] text-muted">
                <Change value={m.wealth_change_12m} base={0} /> since {new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(`${m.months[0]?.month ?? "2026-01"}-01T12:00:00`))}
              </div>
            ) : null}
          </div>
          <div className="flex gap-6 text-[12px]">
            <div>
              <div className="text-muted-2">Investments</div>
              <div className="mt-0.5 font-semibold tabular-nums text-foreground">
                <Money value={s?.total_value_nok} decimals={0} />
              </div>
              {s && parseNumber(s.cost_basis_nok) > 0 ? (
                <div className={cn("text-[11px] tabular-nums", parseNumber(s.unrealized_pl_nok) >= 0 ? "text-healthy" : "text-danger")}>
                  {formatPercent(s.unrealized_pct, { decimals: 0, signed: true })} gain
                </div>
              ) : null}
            </div>
            <div>
              <div className="text-muted-2">Savings</div>
              <div className="mt-0.5 font-semibold tabular-nums text-foreground">
                <Money value={m?.cash_savings_now ?? 0} decimals={0} />
              </div>
            </div>
          </div>
        </div>
        <div className="relative mt-6">
          {m ? <WealthChart months={m.months} height={200} /> : null}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
            <Sparkles className="size-4 text-accent" /> This month&apos;s investment
          </div>
          {pick ? (
            <>
              <div className="mt-3 flex items-start gap-3">
                <ScoreDial score={pick.idea.score} tone={pick.idea.tone} size={48} />
                <div className="min-w-0">
                  <h2 className="text-[18px] font-semibold leading-snug tracking-[-0.02em] text-foreground">
                    {pick.headline}
                  </h2>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{pick.why}</p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3">
                <span className="text-[12px] text-muted">Your monthly amount</span>
                <span className="text-[15px] font-semibold tabular-nums text-foreground">
                  <Money value={pick.amount_nok} decimals={0} />
                </span>
              </div>
            </>
          ) : (
            <p className="mt-3 text-[13px] leading-relaxed text-muted">
              Open Ideas and load today&apos;s market data to get a pick.
            </p>
          )}
          <Button asChild variant="ghost" size="sm" className="mt-auto self-start pt-4">
            <Link href="/ideas">
              See all ideas <ArrowRight />
            </Link>
          </Button>
        </Card>

        <Card className="flex flex-col p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
            <PiggyBank className="size-4 text-accent" /> Saving
          </div>
          {m && parseNumber(m.avg_income) > 0 ? (
            <>
              <div className="mt-3 text-[28px] font-semibold tabular-nums tracking-[-0.03em] text-foreground">
                <Money value={m.suggested_saving} decimals={0} />
                <span className="ml-1 text-[13px] font-medium tracking-normal text-muted">/ month</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{m.save_reason}</p>
              <div className="mt-4 grid grid-cols-3 gap-3 text-[11.5px]">
                <div>
                  <div className="text-muted-2">In</div>
                  <div className="font-medium tabular-nums text-foreground"><Money value={m.avg_income} decimals={0} /></div>
                </div>
                <div>
                  <div className="text-muted-2">Out</div>
                  <div className="font-medium tabular-nums text-foreground"><Money value={m.avg_spending} decimals={0} /></div>
                </div>
                <div>
                  <div className="text-muted-2">Kept</div>
                  <div className="font-medium tabular-nums text-healthy">
                    {m.savings_rate ? formatPercent(m.savings_rate, { decimals: 0 }) : "–"}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-[13px] leading-relaxed text-muted">
              Add this month&apos;s income and spending to see how much you can save.
            </p>
          )}
          {nextGoal ? (
            <div className="mt-4 rounded-2xl bg-surface px-4 py-3">
              <div className="flex items-center justify-between text-[12px]">
                <span className="flex items-center gap-1.5 text-foreground-soft">
                  <Target className="size-3.5 text-accent" /> {nextGoal.year} goal
                  {nextGoal.label ? ` · ${nextGoal.label}` : ""}
                </span>
                <span className="tabular-nums text-muted">{formatPercent(nextGoal.progress, { decimals: 0 })}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/70">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, parseNumber(nextGoal.progress) * 100)}%` }} />
              </div>
            </div>
          ) : null}
          <Button asChild variant="ghost" size="sm" className="mt-auto self-start pt-4">
            <Link href="/money">
              Open money <ArrowRight />
            </Link>
          </Button>
        </Card>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between px-5 pb-2 pt-5 sm:px-6">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">What you own</h2>
          <Link href="/import" className="text-[12px] font-medium text-accent hover:underline">
            Import from Nordnet
          </Link>
        </div>
        {holdings.length === 0 ? (
          <p className="px-5 pb-6 text-[12.5px] text-muted sm:px-6">Nothing yet. Import a Nordnet export to see your holdings.</p>
        ) : (
          <ul>
            {holdings.map((h) => {
              const idea = ideas.data?.ideas.find((i) => i.ticker === h.ticker);
              const gain = parseNumber(h.unrealized_pct);
              return (
                <li key={h.ticker} className="flex items-center gap-3 border-t border-border px-5 py-3.5 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-foreground">{h.name}</div>
                    <div className="text-[11px] text-muted-2">
                      {formatPercent(h.weight, { decimals: 0 })} of portfolio
                    </div>
                  </div>
                  {idea ? <VerdictPill tone={idea.tone} label={idea.verdict} className="hidden sm:inline-flex" /> : null}
                  <div className="text-right">
                    <div className="text-[13.5px] font-semibold tabular-nums text-foreground">
                      <Money value={h.market_value_nok} decimals={0} />
                    </div>
                    <div className={cn("text-[11px] tabular-nums", gain >= 0 ? "text-healthy" : "text-danger")}>
                      {formatPercent(gain, { decimals: 1, signed: true })}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {s && parseNumber(s.cash_nok) !== 0 ? (
          <div className="flex justify-between border-t border-border px-5 py-3 text-[12px] text-muted sm:px-6">
            <span>Cash in Nordnet</span>
            <span className="tabular-nums"><Money value={s.cash_nok} /></span>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
