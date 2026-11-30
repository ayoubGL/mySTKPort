"use client";

import { Database } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { FundamentalsOut } from "@/lib/api";

const fields: { key: string; label: string; kind: "percent" | "number" | "years" }[] = [
  { key: "payout_ratio_earnings", label: "Earnings payout", kind: "percent" },
  { key: "payout_ratio_fcf", label: "Free-cash-flow payout", kind: "percent" },
  { key: "dividend_growth_years", label: "Dividend growth", kind: "years" },
  { key: "cuts_last_10_years", label: "Cuts (10y)", kind: "number" },
  { key: "net_debt_ebitda", label: "Net debt / EBITDA", kind: "number" },
  { key: "interest_coverage", label: "Interest coverage", kind: "number" },
  { key: "pe_ratio", label: "P/E ratio", kind: "number" },
  { key: "dividend_yield", label: "Dividend yield", kind: "percent" },
];

function display(value: unknown, kind: "percent" | "number" | "years"): string {
  if (value === null || value === undefined) return "—";
  if (kind === "percent") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? `${(numeric * 100).toFixed(1)}%` : "—";
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  if (kind === "years") return `${numeric.toFixed(0)} yrs`;
  return numeric.toLocaleString("nb-NO", { maximumFractionDigits: 2 });
}

export function FundamentalsCard({ fundamentals }: { fundamentals: FundamentalsOut | null }) {
  return (
    <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Fundamentals
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            Latest cached snapshot · not real time
          </p>
        </div>
        <Database className="size-4 text-muted-2" />
      </div>

      {fundamentals ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
            {fields.map((field) => (
              <div key={field.key}>
                <div className="text-[9px] uppercase tracking-[0.08em] text-muted-2">
                  {field.label}
                </div>
                <div className="numeric mt-0.5 text-[12px] font-medium text-foreground-soft">
                  {display(fundamentals.payload[field.key], field.kind)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-[9.5px] text-muted-2">
            <Badge variant="outline" className="text-[9px]">
              {fundamentals.provider}
            </Badge>
            <span>
              As of{" "}
              {new Intl.DateTimeFormat("nb-NO", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              }).format(new Date(fundamentals.as_of))}
            </span>
          </div>
        </>
      ) : (
        <p className="mt-5 text-[11.5px] leading-relaxed text-muted">
          No fundamentals are cached for this holding. Refresh live data or enter a vendor
          snapshot; the health score shows missing inputs instead of guessing.
        </p>
      )}
    </section>
  );
}
