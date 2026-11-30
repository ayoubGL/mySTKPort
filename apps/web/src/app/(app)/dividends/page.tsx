"use client";

import {
  ArrowUpRight,
  CalendarDays,
  Coins,
  Info,
  ReceiptText,
} from "lucide-react";
import Link from "next/link";

import { IncomeBars } from "@/components/charts/income-bars";
import { IncomeYearChart } from "@/components/charts/income-year-chart";
import { FadeIn } from "@/components/common/fade-in";
import { ErrorState } from "@/components/common/error-state";
import { Money, Percent } from "@/components/common/money";
import { AddTransactionDialog } from "@/components/portfolio/manual-transaction-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useDividends } from "@/hooks/use-app-data";
import type { DividendEntry, DividendsPage } from "@/lib/api";
import { cn, formatDate, parseDate } from "@/lib/utils";

function DividendsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-9 w-80 max-w-full" />
        <Skeleton className="mt-3 h-3 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[130px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[370px] rounded-card xl:col-span-8" />
        <Skeleton className="h-[370px] rounded-card xl:col-span-4" />
      </div>
      <Skeleton className="h-[400px] rounded-card" />
    </div>
  );
}

function monthKey(value: string): string {
  const date = parseDate(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key: string): string {
  const [year, month] = key.split("-");
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(
    new Date(Number(year), Number(month) - 1, 1),
  );
}

function UpcomingGroup({ entries }: { entries: DividendEntry[] }) {
  const grouped = entries.reduce<Record<string, DividendEntry[]>>((groups, entry) => {
    const key = monthKey(entry.ex_date);
    groups[key] = [...(groups[key] ?? []), entry];
    return groups;
  }, {});
  const keys = Object.keys(grouped).sort();

  if (!entries.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-10 text-center">
        <CalendarDays className="size-5 text-muted-2" />
        <p className="mt-2 text-[12px] font-medium text-foreground">No events stored yet</p>
        <p className="mt-1 max-w-xs text-[10.5px] leading-relaxed text-muted">
          Refresh provider data or record a declared dividend. The projection below remains an
          estimate based on current shares.
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[430px] space-y-4 overflow-y-auto pr-1">
      {keys.map((key) => (
        <div key={key}>
          <div className="sticky top-0 z-10 flex items-center gap-2 bg-card/95 py-1.5 backdrop-blur-sm">
            <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              {monthLabel(key)}
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="space-y-1.5">
            {grouped[key]?.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-3 rounded-xl border border-border/75 bg-surface/50 px-3 py-2.5"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[9px] font-semibold text-accent">
                  {entry.ticker.replace(".OL", "").replace(".SW", "").slice(0, 2)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11.5px] font-medium text-foreground">{entry.ticker}</span>
                    <Badge variant="outline" className="px-1.5 py-0.5 text-[8px]">
                      {entry.type.toLowerCase()}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[9.5px] text-muted">
                    ex {formatDate(entry.ex_date, { month: "short", day: "numeric" })}
                    {entry.pay_date
                      ? ` · pay ${formatDate(entry.pay_date, { month: "short", day: "numeric" })}`
                      : ""}
                  </p>
                </div>
                <div className="text-right">
                  <div className="numeric text-[11px] font-medium text-foreground">
                    <Money value={entry.cash_nok} decimals={0} />
                  </div>
                  <p className="mt-0.5 text-[9px] text-muted-2">
                    <Money
                      value={entry.amount_per_share}
                      currency={entry.currency}
                      decimals={2}
                    />{" "}
                    / share
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function DividendsPage() {
  const dividendsQuery = useDividends();

  if (dividendsQuery.isPending) return <DividendsSkeleton />;
  if (dividendsQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Dividends"
          title="The income calendar."
          description="The dividend view could not be loaded."
        />
        <ErrorState error={dividendsQuery.error} onRetry={() => void dividendsQuery.refetch()} />
      </div>
    );
  }

  const data: DividendsPage = dividendsQuery.data;
  const tax = data.tax;

  return (
    <div>
      <PageHeader
        eyebrow="Dividends"
        title="The income calendar."
        description="What was paid, what is expected, and what it means after tax. Future amounts are scenarios, not promises."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href="/import">
                <ReceiptText /> Import history
              </Link>
            </Button>
            <AddTransactionDialog
              defaultType="DIVIDEND"
              trigger={
                <Button>
                  <Coins /> Record dividend
                </Button>
              }
            />
          </>
        }
      />

      <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Received · TTM</div>
          <Money
            value={data.income_ttm_nok}
            decimals={0}
            animate
            className="mt-2.5 block text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">
            ≈ <Money value={data.monthly_average_nok} decimals={0} /> / month
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Next 12 months · estimate</div>
          <Money
            value={data.next_12m_estimate_nok}
            decimals={0}
            animate
            className="mt-2.5 block text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">
            Projected run-rate <Money value={data.projected_income_nok} decimals={0} />
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Current yield</div>
          <Percent
            value={data.current_yield}
            decimals={2}
            className="mt-2.5 block text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">
            Yield on cost <Percent value={data.yield_on_cost} decimals={2} />
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Upcoming events</div>
          <div className="mt-2.5 text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground">
            {data.upcoming.length}
          </div>
          <div className="mt-2.5 text-[10.5px] text-muted">
            Within 12 months · {new Set(data.upcoming.map((entry) => entry.ticker)).size} holdings
          </div>
        </div>
      </div>

      <div className="mt-3 grid items-stretch gap-3 xl:grid-cols-12 xl:gap-4">
        <FadeIn delay={0.04} className="xl:col-span-8">
          <section className="h-full rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Income rhythm
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Recorded gross dividends by payment month, trailing 12 months
                </p>
              </div>
              <Badge variant="gold">Recorded cash, not forecast</Badge>
            </div>
            <div className="mt-4">
              <IncomeBars months={data.income_by_month} height={240} />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[10px] text-muted">
              <span>
                TTM <Money value={data.income_ttm_nok} decimals={0} className="font-medium" /> ·
                monthly average{" "}
                <Money value={data.monthly_average_nok} decimals={0} className="font-medium" />
              </span>
              <span className="text-muted-2">Gross of withholding tax</span>
            </div>
          </section>
        </FadeIn>

        <FadeIn delay={0.08} className="xl:col-span-4">
          <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Tax glimpse
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  {tax?.account_type === "ASK" ? "ASK · deferred" : "Regular share account"}
                </p>
              </div>
              <TooltipTax />
            </div>
            {tax ? (
              <div className="mt-4 flex-1 space-y-3">
                <div className="rounded-xl border border-border bg-surface/60 px-3.5 py-3">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-muted">
                      {tax.account_type === "ASK" ? "Effective tax rate" : "Dividend tax"}
                    </span>
                    <Percent
                      value={tax.effective_rate}
                      decimals={2}
                      className="font-medium text-foreground"
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted">Estimated shielding</span>
                    <Money
                      value={tax.estimated_shielding_nok}
                      decimals={0}
                      className="font-medium text-foreground-soft"
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted">
                      {tax.account_type === "ASK" ? "Deferred tax estimate" : "Annual tax estimate"}
                    </span>
                    <Money
                      value={
                        tax.account_type === "ASK"
                          ? tax.deferred_tax_nok
                          : tax.norwegian_dividend_tax_nok
                      }
                      decimals={0}
                      className="font-medium text-foreground-soft"
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted">Foreign withholding seen</span>
                    <Money
                      value={tax.foreign_withholding_nok}
                      decimals={0}
                      className="font-medium text-foreground-soft"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-muted">After-tax dividend view</span>
                  <Money
                    value={tax.after_tax_dividends_nok}
                    decimals={0}
                    className="font-medium"
                  />
                </div>
                <p className="text-[10px] leading-relaxed text-muted">
                  {tax.annual_note}
                </p>
                {tax.provisional ? (
                  <div className="flex items-start gap-2 rounded-xl border border-watch/15 bg-watch-soft/55 px-3 py-2 text-[9.5px] leading-relaxed text-foreground-soft">
                    <Info className="mt-0.5 size-3 shrink-0 text-watch" />
                    A parameter is provisional. Verify against Skatteetaten before relying on it.
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 text-[11px] text-muted">Tax settings are not configured.</p>
            )}
            <Link
              href="/settings#tax"
              className="focus-ring mt-4 inline-flex items-center gap-1 rounded-full border-t border-border pt-3 text-[10.5px] font-medium text-accent"
            >
              Review tax assumptions <ArrowUpRight className="size-3" />
            </Link>
          </section>
        </FadeIn>
      </div>

      <div className="mt-3 grid items-stretch gap-3 xl:grid-cols-12 xl:gap-4">
        <FadeIn delay={0.12} className="xl:col-span-7">
          <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Upcoming payments
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Stored schedule · estimated cash on current shares
                </p>
              </div>
              <CalendarDays className="size-4 text-muted-2" />
            </div>
            <div className="mt-3">
              <UpcomingGroup entries={data.upcoming} />
            </div>
            <p className="mt-3 border-t border-border pt-3 text-[9.5px] leading-relaxed text-muted-2">
              Ex-date and pay-date can differ. A scheduled payment is not guaranteed and may be
              changed by the company.
            </p>
          </section>
        </FadeIn>

        <FadeIn delay={0.16} className="xl:col-span-5">
          <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Income by year
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  Recorded dividends · current year is incomplete
                </p>
              </div>
              <Coins className="size-4 text-muted-2" />
            </div>
            <div className="mt-3">
              <IncomeYearChart years={data.income_by_year} />
            </div>
            <div className="mt-auto space-y-2 border-t border-border pt-3">
              {[...data.income_by_year]
                .reverse()
                .slice(0, 4)
                .map((year) => (
                  <div key={year.year} className="flex items-center justify-between text-[10.5px]">
                    <span className="text-muted">
                      {year.year}
                      {year.complete ? "" : " · partial"}
                    </span>
                    <Money
                      value={year.amount_nok}
                      decimals={0}
                      className="font-medium text-foreground-soft"
                    />
                  </div>
                ))}
            </div>
          </section>
        </FadeIn>
      </div>

      <FadeIn delay={0.2} className="mt-3">
        <section className="overflow-hidden rounded-card border border-border bg-card shadow-soft">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                Recorded payments
              </h2>
              <p className="mt-0.5 text-[11px] text-muted">Trailing 12 months of actual dividends</p>
            </div>
            <Badge variant="outline">{data.recent.length} payments</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px]">
              <thead>
                <tr className="border-b border-border bg-surface/40 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                  <th className="px-5 py-2.5 text-left sm:px-6">Ex-date</th>
                  <th className="px-2 py-2.5 text-left">Pay date</th>
                  <th className="px-2 py-2.5 text-left">Holding</th>
                  <th className="px-2 py-2.5 text-left">Type</th>
                  <th className="px-2 py-2.5 text-right">Per share</th>
                  <th className="px-5 py-2.5 text-right sm:px-6">Cash received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/75">
                {[...data.recent].reverse().slice(0, 30).map((entry) => (
                  <tr key={entry.id} className="hover:bg-surface/60">
                    <td className="px-5 py-2.5 text-[11px] text-muted sm:px-6">
                      {formatDate(entry.ex_date)}
                    </td>
                    <td className="px-2 py-2.5 text-[11px] text-muted">
                      {formatDate(entry.pay_date)}
                    </td>
                    <td className="px-2 py-2.5">
                      <span className="text-[11px] font-medium text-foreground">{entry.ticker}</span>
                      <span className="ml-1.5 text-[10px] text-muted">{entry.name}</span>
                    </td>
                    <td className="px-2 py-2.5">
                      <Badge
                        variant={entry.type === "SPECIAL" ? "gold" : "outline"}
                        className="text-[8.5px]"
                      >
                        {entry.type.toLowerCase()}
                      </Badge>
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Money
                        value={entry.amount_per_share}
                        currency={entry.currency}
                        decimals={2}
                        className="text-[11px] text-muted"
                      />
                    </td>
                    <td className="px-5 py-2.5 text-right sm:px-6">
                      <Money
                        value={entry.cash_nok}
                        decimals={2}
                        className="text-[11px] font-medium text-foreground-soft"
                      />
                    </td>
                  </tr>
                ))}
                {data.recent.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-[12px] text-muted">
                      No dividends recorded yet. Import a statement or add one manually.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </FadeIn>

      <div className={cn("mt-4 grid gap-2 text-[9.5px] leading-relaxed text-muted-2")}>
        {data.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </div>
  );
}

function TooltipTax() {
  return (
    <span className="group relative inline-flex">
      <Info className="size-3.5 text-muted-2" />
      <span className="pointer-events-none absolute right-0 top-6 z-20 hidden w-64 rounded-xl border border-border bg-card p-3 text-[10px] leading-relaxed text-muted shadow-float group-hover:block">
        Informational estimate prepared from editable parameters and imported tax withheld. It is
        not legal or tax advice. Verify with Skatteetaten.
      </span>
    </span>
  );
}
