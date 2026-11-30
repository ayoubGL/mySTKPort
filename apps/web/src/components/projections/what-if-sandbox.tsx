"use client";

import { useMutation } from "@tanstack/react-query";
import {
  ArrowRight,
  BookmarkCheck,
  FlaskConical,
  LoaderCircle,
  MessageCircle,
  RotateCw,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Money, Percent } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api, errorMessage } from "@/lib/api";
import type {
  Candidate,
  FanChart as FanChartData,
  PortfolioSummary,
  WhatIfResult,
} from "@/lib/api";
import { cn, formatNOK, parseNumber } from "@/lib/utils";

type Action = "add" | "sell";

export function WhatIfSandbox({
  summary,
  watchlist,
  baseFan,
  horizon,
  monthly,
}: {
  summary: PortfolioSummary;
  watchlist: Candidate[];
  baseFan?: FanChartData;
  horizon: number;
  monthly: number;
}) {
  const [action, setAction] = useState<Action>("add");
  const [ticker, setTicker] = useState("");
  const [amount, setAmount] = useState("1000");
  const [recorded, setRecorded] = useState(false);

  const options = useMemo(() => {
    const held = summary.holdings.map((holding) => ({
      ticker: holding.ticker,
      name: holding.name,
    }));
    if (action === "sell") return held;
    const seen = new Set(held.map((item) => item.ticker));
    const watched = watchlist
      .filter((candidate) => !seen.has(candidate.ticker))
      .map((candidate) => ({ ticker: candidate.ticker, name: candidate.name }));
    return [...held, ...watched];
  }, [action, summary.holdings, watchlist]);

  const run = useMutation({
    mutationFn: async () => {
      if (!ticker) throw new Error("Choose a holding or candidate.");
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error("Enter a positive amount.");
      }
      const change =
        action === "add"
          ? { additions: [{ ticker, amount_nok: String(value) }] }
          : { removals: [{ ticker, amount_nok: String(value) }] };
      const result = await api.whatIf(change);
      const alternativeFan =
        action === "add"
          ? await api.projectionsFan({
              horizon_years: horizon,
              monthly_contribution: String(monthly),
              initial_addition_nok: String(value),
              simulations: 1500,
            })
          : null;
      return { result, alternativeFan };
    },
    onSuccess: () => {
      setRecorded(false);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const record = useMutation({
    mutationFn: () => {
      const result = run.data?.result;
      if (!result) throw new Error("Run the scenario first.");
      const before = result.before;
      const after = result.after;
      return api.createJournal({
        title: `${action === "add" ? "Considered adding" : "Considered selling"} ${
          ticker
        } (${formatNOK(amount, { decimals: 0 })})`,
        body: [
          `What-if sandbox scenario, not a trade.`,
          `Portfolio yield ${(parseNumber(before.current_yield) * 100).toFixed(2)}% → ${(parseNumber(after.current_yield) * 100).toFixed(2)}%.`,
          `Income run-rate ${formatNOK(before.income_nok, { decimals: 0 })} → ${formatNOK(after.income_nok, { decimals: 0 })}.`,
          `Largest position ${(parseNumber(before.largest_weight) * 100).toFixed(1)}% → ${(parseNumber(after.largest_weight) * 100).toFixed(1)}%.`,
          `Assumptions: additions are modelled as external capital; fees are not applied.`,
        ].join("\n"),
        tags: ["what-if", "decision", action === "add" ? "adding" : "selling"],
      });
    },
    onSuccess: () => {
      setRecorded(true);
      toast.success("Scenario recorded in the decision journal", {
        description: "The simulation itself is still ephemeral; only your note was saved.",
      });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const result: WhatIfResult | undefined = run.data?.result;
  const alternative = run.data?.alternativeFan;
  const baseFinal = baseFan?.bands.at(-1);
  const alternativeFinal = alternative?.bands.at(-1);
  const p50Delta =
    baseFinal && alternativeFinal
      ? parseNumber(alternativeFinal.p50_nok) - parseNumber(baseFinal.p50_nok)
      : null;

  return (
    <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="size-4 text-accent" />
            <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
              What-if sandbox
            </h2>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Try an addition or a sale. Nothing is persisted unless you record the decision.
          </p>
        </div>
        <Segmented<Action>
          value={action}
          onChange={(value) => {
            setAction(value);
            setTicker("");
            run.reset();
            setRecorded(false);
          }}
          size="sm"
          options={[
            { value: "add", label: "Add" },
            { value: "sell", label: "Sell" },
          ]}
        />
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-3 rounded-2xl border border-border bg-surface/45 p-4">
          <div>
            <label htmlFor="sandbox-ticker" className="mb-1 block text-[10px] font-medium text-muted">
              {action === "add" ? "Security to add" : "Holding to sell"}
            </label>
            <Select
              id="sandbox-ticker"
              value={ticker}
              onChange={(event) => {
                setTicker(event.target.value);
                run.reset();
              }}
              className="h-9 text-[12px]"
            >
              <option value="">Choose…</option>
              {options.map((option) => (
                <option key={option.ticker} value={option.ticker}>
                  {option.ticker} · {option.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="sandbox-amount" className="mb-1 block text-[10px] font-medium text-muted">
              Amount
            </label>
            <div className="relative">
              <Input
                id="sandbox-amount"
                type="number"
                min="1"
                step="100"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  run.reset();
                }}
                className="numeric h-9 pr-11 text-[12px]"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                NOK
              </span>
            </div>
          </div>
          <p className="text-[9.5px] leading-relaxed text-muted-2">
            {action === "add"
              ? "Additions are modelled as new external capital, not cash already in the portfolio."
              : "Sale proceeds are modelled as cash. Total portfolio value is unchanged."}{" "}
            To test a change in monthly contributions, use the scenario controls above.
          </p>
          <Button
            className="w-full"
            onClick={() => run.mutate()}
            disabled={run.isPending || !ticker}
          >
            {run.isPending ? <LoaderCircle className="animate-spin" /> : <FlaskConical />}
            Run what-if
          </Button>
        </div>

        <div className="rounded-2xl border border-border bg-surface/25 p-4">
          {run.isError ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="max-w-sm text-[11px] leading-relaxed text-muted">
                {errorMessage(run.error)}
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => run.mutate()}>
                <RotateCw /> Try again
              </Button>
            </div>
          ) : result ? (
            <div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SandboxMetric
                  label="Yield"
                  before={result.before.current_yield}
                  after={result.after.current_yield}
                  delta={result.deltas.current_yield ?? "0"}
                  kind="percent"
                />
                <SandboxMetric
                  label="Income / yr"
                  before={result.before.income_nok}
                  after={result.after.income_nok}
                  delta={result.deltas.income_nok ?? "0"}
                  kind="money"
                />
                <SandboxMetric
                  label="Largest"
                  before={result.before.largest_weight}
                  after={result.after.largest_weight}
                  delta={result.deltas.largest_weight ?? "0"}
                  kind="percent"
                />
                <SandboxMetric
                  label="HHI"
                  before={result.before.hhi}
                  after={result.after.hhi}
                  delta={result.deltas.hhi ?? "0"}
                  kind="number"
                />
              </div>
              {p50Delta !== null && alternativeFinal && baseFinal ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-[10px]">
                  <span className="text-muted">
                    Median value at year {alternativeFinal.year}:{" "}
                    <Money value={alternativeFinal.p50_nok} decimals={0} className="font-medium" />
                  </span>
                  <span className={cn("font-medium", p50Delta >= 0 ? "text-healthy" : "text-danger")}>
                    <Money value={p50Delta} decimals={0} signed /> vs base fan
                  </span>
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-border pt-3 text-[9.5px] leading-relaxed text-muted-2">
                <span className="rounded-full border border-border bg-card px-2 py-1">Not saved</span>
                <span className="max-w-md">
                  Scenario based on stated assumptions. Not a forecast or advice.
                </span>
                <div className="ml-auto flex gap-1.5">
                  {recorded ? (
                    <Button size="sm" variant="soft" disabled>
                      <BookmarkCheck /> Recorded
                    </Button>
                  ) : (
                    <Button size="sm" variant="soft" onClick={() => record.mutate()} disabled={record.isPending}>
                      {record.isPending ? <LoaderCircle className="animate-spin" /> : <BookmarkCheck />}
                      Record decision
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/assistant?context=what-if&ticker=${ticker}`}>
                      <MessageCircle /> Ask
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-32 flex-col items-center justify-center text-center">
              <p className="text-[11.5px] font-medium text-foreground-soft">
                Your scenario will appear here
              </p>
              <p className="mt-1 max-w-xs text-[10px] leading-relaxed text-muted">
                Compare yield, income, concentration and the median fan-chart outcome before
                recording anything.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SandboxMetric({
  label,
  before,
  after,
  delta,
  kind,
}: {
  label: string;
  before: string;
  after: string;
  delta: string;
  kind: "percent" | "money" | "number";
}) {
  const positive = parseNumber(delta) >= 0;
  return (
    <div>
      <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">{label}</div>
      <div className="mt-1 flex items-center gap-1 text-[10px]">
        <span className="numeric text-muted">
          {kind === "money" ? (
            <Money value={before} decimals={0} />
          ) : kind === "number" ? (
            Number(before).toFixed(3)
          ) : (
            <Percent value={before} decimals={2} />
          )}
        </span>
        <ArrowRight className="size-2 text-muted-2" />
        <span className="numeric font-medium text-foreground">
          {kind === "money" ? (
            <Money value={after} decimals={0} />
          ) : kind === "number" ? (
            Number(after).toFixed(3)
          ) : (
            <Percent value={after} decimals={2} />
          )}
        </span>
      </div>
      <div className={cn("mt-0.5 text-[9px]", positive ? "text-healthy" : "text-danger")}>
        {kind === "number"
          ? `${positive ? "+" : ""}${Number(delta).toFixed(3)}`
          : kind === "money"
            ? <Money value={delta} decimals={0} signed />
            : <Percent value={delta} decimals={2} signed />}
      </div>
    </div>
  );
}
