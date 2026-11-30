"use client";

import { Coins, PiggyBank, ShieldCheck, Sprout } from "lucide-react";

import { Money, Percent } from "@/components/common/money";
import { Badge } from "@/components/ui/badge";
import type { PortfolioSummary } from "@/lib/api";
import { cn } from "@/lib/utils";

function StatShell({
  icon,
  label,
  children,
  footer,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group relative flex min-h-[142px] flex-col justify-between rounded-card border border-border bg-card p-4.5 shadow-soft transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-[0_2px_4px_rgba(23,33,27,0.04),0_16px_40px_rgba(23,33,27,0.045)] sm:p-5",
        className,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          {label}
        </span>
        <span className="flex size-7 items-center justify-center rounded-lg bg-surface text-muted-2 transition-colors group-hover:text-accent [&_svg]:size-3.5">
          {icon}
        </span>
      </div>
      <div className="mt-2.5">{children}</div>
      <div className="mt-3 text-[10.5px] text-muted">{footer}</div>
    </div>
  );
}

export function StatGrid({ summary }: { summary: PortfolioSummary }) {
  const counts = summary.health_counts;
  const score = summary.weighted_health_score;
  const totalHealth = counts.healthy + counts.watch + counts.red_flag + counts.insufficient_data;
  const healthTotal = Math.max(1, totalHealth);
  const monthlyIncome = Number(summary.income_ttm_nok) / 12;

  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatShell
        icon={<Coins />}
        label="Dividend income · TTM"
        footer={
          <span>
            Projected{" "}
            <Money
              value={summary.projected_income_nok}
              decimals={0}
              className="font-medium text-foreground-soft"
            />{" "}
            / yr
          </span>
        }
      >
        <Money
          value={summary.income_ttm_nok}
          decimals={0}
          animate
          className="text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground sm:text-[27px]"
        />
        <div className="mt-1 text-[10.5px] text-muted">
          ≈ <Money value={monthlyIncome} decimals={0} /> / month recorded
        </div>
      </StatShell>

      <StatShell
        icon={<Sprout />}
        label="Yield on cost"
        footer={
          <span>
            Current yield{" "}
            <Percent
              value={summary.current_yield}
              className="font-medium text-foreground-soft"
            />
          </span>
        }
      >
        <Percent
          value={summary.yield_on_cost}
          decimals={2}
          className="text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground sm:text-[27px]"
        />
        <div className="mt-1 text-[10.5px] text-muted">Income vs. what you paid</div>
      </StatShell>

      <StatShell
        icon={<ShieldCheck />}
        label="Portfolio health"
        footer={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
            <span className="inline-flex items-center gap-1 text-healthy">
              <span className="size-1.5 rounded-full bg-current" />
              {counts.healthy} healthy
            </span>
            <span className="inline-flex items-center gap-1 text-watch">
              <span className="size-1.5 rounded-full bg-current" />
              {counts.watch} watch
            </span>
            {counts.red_flag > 0 ? (
              <span className="inline-flex items-center gap-1 text-danger">
                <span className="size-1.5 rounded-full bg-current" />
                {counts.red_flag} flag
              </span>
            ) : null}
          </div>
        }
      >
        <div className="flex items-end gap-1.5">
          <span className="numeric text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground sm:text-[27px]">
            {score ? Number(score).toFixed(1) : "—"}
          </span>
          <span className="mb-0.5 text-[10.5px] text-muted">/ 100</span>
        </div>
        <div className="mt-2.5 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
          <span
            className="h-full rounded-l-full bg-healthy"
            style={{ width: `${(counts.healthy / healthTotal) * 100}%` }}
          />
          <span
            className="h-full bg-watch"
            style={{ width: `${(counts.watch / healthTotal) * 100}%` }}
          />
          <span
            className="h-full bg-danger"
            style={{ width: `${(counts.red_flag / healthTotal) * 100}%` }}
          />
          <span
            className="h-full rounded-r-full bg-foreground/10"
            style={{ width: `${(counts.insufficient_data / healthTotal) * 100}%` }}
          />
        </div>
      </StatShell>

      <StatShell
        icon={<PiggyBank />}
        label="Your contributions"
        footer={
          <span className="inline-flex items-center gap-1.5">
            Lifetime gain
            <Money
              value={summary.total_return_nok}
              decimals={0}
              signed
              className={cn(
                "font-medium",
                Number(summary.total_return_nok) >= 0 ? "text-healthy" : "text-danger",
              )}
            />
          </span>
        }
      >
        <Money
          value={summary.contributions_nok}
          decimals={0}
          animate
          className="text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground sm:text-[27px]"
        />
        <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-muted">
          <Badge variant="outline" className="px-1.5 py-0.5 text-[9px]">
            {summary.holdings_count} holdings
          </Badge>
          <span>+ cash</span>
        </div>
      </StatShell>
    </div>
  );
}
