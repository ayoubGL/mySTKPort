"use client";

import { AlertTriangle, Check, CircleDashed, Clock, Minus, Sparkles } from "lucide-react";

import type { Idea, IdeaTone } from "@/lib/simple-api";
import { cn, formatCurrency, formatPercent, parseNumber } from "@/lib/utils";

const toneStyles: Record<IdeaTone, string> = {
  good: "bg-healthy-soft text-healthy border-healthy/20",
  ok: "bg-info-soft text-info border-info/20",
  warn: "bg-watch-soft text-watch border-watch/20",
  bad: "bg-danger-soft text-danger border-danger/20",
  muted: "bg-surface text-muted border-border",
};

const toneIcon: Record<IdeaTone, typeof Check> = {
  good: Sparkles,
  ok: Check,
  warn: Clock,
  bad: AlertTriangle,
  muted: CircleDashed,
};

const toneStroke: Record<IdeaTone, string> = {
  good: "var(--healthy)",
  ok: "var(--info)",
  warn: "var(--watch)",
  bad: "var(--danger)",
  muted: "var(--muted-2)",
};

export function VerdictPill({ tone, label, className }: { tone: IdeaTone; label: string; className?: string }) {
  const Icon = toneIcon[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        toneStyles[tone],
        className,
      )}
    >
      <Icon className="size-3" strokeWidth={2.4} aria-hidden />
      {label}
    </span>
  );
}

export function ScoreDial({ score, tone, size = 44 }: { score: number; tone: IdeaTone; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`Score ${score} of 100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={toneStroke[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * filled} ${c}`}
          style={{ transition: "stroke-dasharray 600ms cubic-bezier(.16,1,.3,1)" }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold tabular-nums tracking-[-0.02em] text-foreground">
        {score > 0 ? score : <Minus className="size-3.5 text-muted-2" />}
      </span>
    </div>
  );
}

export function ReturnText({ value }: { value: string | null }) {
  if (value === null) return <span className="text-muted-2">–</span>;
  const n = parseNumber(value);
  return (
    <span className={cn("tabular-nums", n >= 0 ? "text-healthy" : "text-danger")}>
      {formatPercent(n, { decimals: 0, signed: true })}
    </span>
  );
}

export function IdeaStats({ idea }: { idea: Idea }) {
  return (
    <dl className="grid grid-cols-3 gap-3 text-[11px]">
      <div>
        <dt className="text-muted-2">Price</dt>
        <dd className="mt-0.5 font-medium tabular-nums text-foreground">
          {parseNumber(idea.price) > 0 ? formatCurrency(idea.price, idea.currency, 2) : "–"}
        </dd>
      </div>
      <div>
        <dt className="text-muted-2">Dividend</dt>
        <dd className="mt-0.5 font-medium tabular-nums text-foreground">
          {parseNumber(idea.dividend_yield) > 0 ? formatPercent(idea.dividend_yield) : "None"}
        </dd>
      </div>
      <div>
        <dt className="text-muted-2">1 year</dt>
        <dd className="mt-0.5 font-medium">
          <ReturnText value={idea.one_year_return} />
        </dd>
      </div>
    </dl>
  );
}

export function ScoreBreakdown({ idea }: { idea: Idea }) {
  const rows: { key: keyof Idea["parts"]; label: string; weight: string }[] = [
    { key: "quality", label: "Quality", weight: "45%" },
    { key: "income", label: "Dividend", weight: "25%" },
    { key: "trend", label: "Trend", weight: "15%" },
    { key: "fit", label: "Fits you", weight: "15%" },
  ];
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {rows.map((row) => (
        <div key={row.key}>
          <div className="flex items-baseline justify-between text-[10.5px]">
            <span className="text-muted">{row.label}</span>
            <span className="tabular-nums text-muted-2">{idea.parts[row.key]}</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-border/70">
            <div
              className="h-full rounded-full bg-accent/70"
              style={{ width: `${Math.max(2, idea.parts[row.key])}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
