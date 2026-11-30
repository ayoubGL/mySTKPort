"use client";

import { ArrowDownRight, ArrowUpRight, Info, Sparkles } from "lucide-react";
import Link from "next/link";

import { HeroChart } from "@/components/charts/hero-chart";
import { Money, Percent } from "@/components/common/money";
import { Tooltip } from "@/components/ui/tooltip";
import type { PortfolioSummary } from "@/lib/api";
import { cn, formatDate, parseNumber } from "@/lib/utils";

function ChangePill({
  value,
  percent,
  label,
}: {
  value: string;
  percent: string | null;
  label: string;
}) {
  const numeric = parseNumber(value);
  const positive = numeric >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10.5px] font-medium",
        positive
          ? "border-[#a8e6c9]/20 bg-[#a8e6c9]/10 text-[#bce8d2]"
          : "border-[#efa49d]/20 bg-[#efa49d]/10 text-[#f3b8b2]",
      )}
    >
      {positive ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
      <span className="tabular-nums">
        <Money value={value} decimals={0} signed />
      </span>
      {percent ? (
        <>
          <span className="opacity-50">·</span>
          <Percent value={percent} signed />
        </>
      ) : null}
      <span className="ml-0.5 opacity-60">{label}</span>
    </span>
  );
}

export function ValueCard({ summary }: { summary: PortfolioSummary }) {
  return (
    <div className="grain relative flex min-h-[382px] flex-col overflow-hidden rounded-card border border-white/[0.055] bg-sidebar p-5 text-sidebar-foreground shadow-float sm:p-7">
      <div
        className="pointer-events-none absolute -right-28 -top-44 size-[420px] rounded-full border border-white/[0.055]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-12 -top-28 size-[280px] rounded-full border border-white/[0.045]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-16 bottom-10 h-[220px] w-[420px] rounded-full bg-[#a8e6c9]/[0.035] blur-3xl"
        aria-hidden
      />

      <div className="relative z-10 flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#b6cbbd]">
            Total portfolio value
            <Tooltip
              content={
                <span>
                  Market value of all holdings plus uninvested cash. Prices are cached locally;
                  see Data status for freshness.
                </span>
              }
            >
              <button
                type="button"
                className="focus-ring rounded-full text-[#91ac9c] transition-colors hover:text-[#d7e6dd]"
                aria-label="What is included in total portfolio value?"
              >
                <Info className="size-3" />
              </button>
            </Tooltip>
          </div>
          <div className="mt-3.5 flex flex-wrap items-end gap-x-3 gap-y-1">
            <Money
              value={summary.total_value_nok}
              decimals={0}
              animate
              className="text-gradient-cream text-[39px] font-semibold leading-none tracking-[-0.055em] sm:text-[46px]"
            />
            <span className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[#93ab9c]">
              NOK
            </span>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.055] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-[#c4d5c9]">
            <Sparkles className="size-2.5 text-[#a8e6c9]" />
            {summary.active_account?.type === "ASK" ? "ASK account" : "Share account"}
          </div>
          <span className="text-[9.5px] text-[#8fa89a]">
            As of {formatDate(summary.as_of, { month: "short", day: "numeric" })}
          </span>
        </div>
      </div>

      <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2">
        <ChangePill
          value={summary.day_change_nok}
          percent={summary.day_change_pct}
          label="today"
        />
        {summary.month_return_pct ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-1 text-[10.5px] text-[#bfd0c4]">
            <Percent value={summary.month_return_pct} signed />{" "}
            <span className="opacity-55">this month</span>
          </span>
        ) : null}
      </div>

      <div className="relative z-10 mt-4 h-[112px]">
        <HeroChart timeline={summary.timeline} />
      </div>

      <div className="relative z-10 mt-3 grid grid-cols-3 divide-x divide-white/[0.08] border-t border-white/[0.08] pt-4">
        <div className="pr-3">
          <div className="text-[9px] font-medium uppercase tracking-[0.12em] text-[#8fa89a]">
            Since inception
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <Percent
              value={summary.since_inception_xirr}
              signed
              className="text-[15px] font-medium text-[#ecf3ed]"
            />
            <span className="text-[9px] text-[#8fa89a]">XIRR</span>
          </div>
        </div>
        <div className="px-3">
          <div className="text-[9px] font-medium uppercase tracking-[0.12em] text-[#8fa89a]">
            Total gain
          </div>
          <div className="mt-1.5 text-[15px] font-medium text-[#ecf3ed]">
            <Money value={summary.total_return_nok} decimals={0} signed />
          </div>
        </div>
        <div className="pl-3">
          <div className="text-[9px] font-medium uppercase tracking-[0.12em] text-[#8fa89a]">
            Cash available
          </div>
          <Link
            href="/plan"
            className="focus-ring mt-1.5 inline-flex items-center gap-1 text-[15px] font-medium text-[#ecf3ed] transition-colors hover:text-[#a8e6c9]"
          >
            <Money value={summary.cash_nok} decimals={0} />
            <ArrowUpRight className="size-3 opacity-50" />
          </Link>
        </div>
      </div>
    </div>
  );
}
