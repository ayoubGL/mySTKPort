"use client";

import { CircleAlert, CircleCheck, CircleHelp, Info, OctagonAlert } from "lucide-react";

import { HealthBadge } from "@/components/common/health-badge";
import { Percent } from "@/components/common/money";
import { Tooltip } from "@/components/ui/tooltip";
import type { HoldingDetail } from "@/lib/api";
import { cn, healthTone, parseNumber } from "@/lib/utils";

const stateIcon = {
  good: CircleCheck,
  neutral: CircleAlert,
  warn: OctagonAlert,
  missing: CircleHelp,
} as const;

const stateStyles = {
  good: "text-healthy",
  neutral: "text-watch",
  warn: "text-danger",
  missing: "text-muted-2",
} as const;

const toneStyles = {
  healthy: "var(--healthy)",
  watch: "var(--watch)",
  danger: "var(--danger)",
  unknown: "var(--muted-2)",
} as const;

export function HealthBreakdown({ health }: { health: NonNullable<HoldingDetail["health"]> }) {
  const tone = healthTone(health.status);
  const score = health.score ?? 0;
  const ringColor = toneStyles[tone];

  return (
    <section className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Dividend health
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">Explainable, sector-aware scoring</p>
        </div>
        <Tooltip content="A heuristic 0–100 score. It is not a credit rating, a buy signal or a price forecast.">
          <button
            type="button"
            className="focus-ring rounded-full text-muted-2 hover:text-muted"
            aria-label="About the dividend health score"
          >
            <Info className="size-3.5" />
          </button>
        </Tooltip>
      </div>

      <div className="mt-5 flex items-center gap-4">
        <div
          className="relative flex size-[88px] shrink-0 items-center justify-center rounded-full"
          style={{
            background: `conic-gradient(${ringColor} ${score * 3.6}deg, color-mix(in srgb, var(--border) 78%, transparent) 0deg)`,
          }}
          role="img"
          aria-label={`Health score ${health.score ?? "unknown"} out of 100`}
        >
          <div className="flex size-[70px] flex-col items-center justify-center rounded-full bg-card">
            <span className="numeric text-[24px] font-semibold leading-none tracking-[-0.04em] text-foreground">
              {health.score ?? "—"}
            </span>
            <span className="mt-0.5 text-[8px] font-medium uppercase tracking-[0.12em] text-muted-2">
              / 100
            </span>
          </div>
        </div>
        <div className="min-w-0">
          <HealthBadge status={health.status} score={null} />
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            Confidence{" "}
            <Percent
              value={health.confidence}
              className="font-medium text-foreground-soft"
            />{" "}
            · {health.components.filter((component) => component.score === null).length} of{" "}
            {health.components.length} inputs missing
          </p>
          <p className="mt-1 text-[9.5px] text-muted-2">
            Updated {new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(health.as_of))}
          </p>
        </div>
      </div>

      {health.flags.length ? (
        <div className="mt-4 space-y-1.5 rounded-xl border border-watch/15 bg-watch-soft/45 px-3 py-2.5">
          {health.flags.slice(0, 4).map((flag) => (
            <div key={flag} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-foreground-soft">
              <OctagonAlert className="mt-0.5 size-3 shrink-0 text-watch" />
              <span>{flag}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-5 space-y-3.5">
        {health.components.map((component) => {
          const Icon = stateIcon[component.state as keyof typeof stateIcon] ?? CircleHelp;
          const contribution = parseNumber(component.contribution);
          return (
            <div key={component.key}>
              <div className="flex items-center gap-2">
                <Icon
                  className={cn(
                    "size-3.5 shrink-0",
                    stateStyles[component.state as keyof typeof stateStyles] ?? "text-muted",
                  )}
                />
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground-soft">
                  {component.label}
                </span>
                <span className="numeric text-[10.5px] text-muted">
                  {component.display_value}
                </span>
                <span className="numeric w-6 text-right text-[10.5px] font-medium text-foreground">
                  {component.score ?? "—"}
                </span>
              </div>
              <div className="ml-5.5 mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/[0.055]">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-700",
                    component.state === "good"
                      ? "bg-healthy"
                      : component.state === "neutral"
                        ? "bg-watch"
                        : component.state === "warn"
                          ? "bg-danger"
                          : "bg-muted-2/40",
                  )}
                  style={{ width: `${component.score ?? 0}%` }}
                />
              </div>
              <p className="ml-5.5 mt-1 text-[9px] leading-relaxed text-muted-2">
                {component.threshold}. Weight {component.weight}% · contribution{" "}
                {component.score !== null ? `${contribution.toFixed(1)} pts` : "—"}.
              </p>
            </div>
          );
        })}
      </div>

      <p className="mt-auto border-t border-border pt-3.5 text-[9.5px] leading-relaxed text-muted-2">
        {health.policy_note || "Policy not confirmed."} Missing data lowers confidence and is
        shown explicitly; it is never silently estimated.
      </p>
    </section>
  );
}
