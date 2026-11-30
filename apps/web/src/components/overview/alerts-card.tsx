"use client";

import {
  ArrowUpRight,
  CircleAlert,
  CircleCheckBig,
  Info,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";

import type { Alert, PortfolioSummary } from "@/lib/api";
import { cn } from "@/lib/utils";

const severity = {
  critical: {
    icon: ShieldAlert,
    classes: "border-danger/15 bg-danger-soft/65 text-danger",
  },
  warning: {
    icon: CircleAlert,
    classes: "border-watch/15 bg-watch-soft/65 text-watch",
  },
  info: {
    icon: Info,
    classes: "border-info/15 bg-info-soft/65 text-info",
  },
};

export function AlertsCard({ summary }: { summary: PortfolioSummary }) {
  const alerts = summary.alerts.slice(0, 3);

  return (
    <div className="flex h-full flex-col rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Needs attention
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">Rules and data worth a second look</p>
        </div>
        <span className="flex size-6 items-center justify-center rounded-full border border-border bg-surface text-[10px] font-semibold text-muted">
          {alerts.length}
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          <div className="flex size-11 items-center justify-center rounded-2xl border border-healthy/15 bg-healthy-soft text-healthy">
            <CircleCheckBig className="size-5" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-foreground">Nothing needs a decision</p>
          <p className="mt-1 max-w-[210px] text-[11px] leading-relaxed text-muted">
            Your rules and data look clear. Keep following the monthly rhythm.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {alerts.map((alert: Alert) => {
            const tone = severity[alert.severity];
            const Icon = tone.icon;
            return (
              <div
                key={alert.id}
                className={cn("rounded-2xl border p-3.5", tone.classes)}
              >
                <div className="flex gap-2.5">
                  <Icon className="mt-0.5 size-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium leading-snug text-foreground">
                      {alert.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-muted">
                      {alert.message}
                    </p>
                    {alert.action_href ? (
                      <Link
                        href={alert.action_href}
                        className="focus-ring mt-2 inline-flex items-center gap-1 rounded text-[10.5px] font-medium text-foreground-soft hover:text-accent"
                      >
                        {alert.action_label ?? "Review"}
                        <ArrowUpRight className="size-3" />
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {summary.concentration_warnings.length > 0 ? (
        <div className="mt-3 flex items-start gap-2 border-t border-border pt-3 text-[10px] leading-relaxed text-muted-2">
          <span className="mt-1 size-1 shrink-0 rounded-full bg-muted-2" />
          <p>{summary.concentration_warnings[0]}</p>
        </div>
      ) : null}
    </div>
  );
}
