"use client";

import { AlertTriangle, ArrowUpRight, Check, Copy, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ImportRow, ImportPreview } from "@/lib/api";
import { actionLabel, cn, formatDate, formatShares } from "@/lib/utils";

const cashTypes = new Set(["DEPOSIT", "WITHDRAWAL", "FEE", "FX"]);

const statusConfig = {
  new: { label: "New", variant: "healthy" as const, icon: Check },
  duplicate: { label: "Duplicate", variant: "neutral" as const, icon: Copy },
  conflict: { label: "Conflict", variant: "danger" as const, icon: XCircle },
  needs_review: { label: "Needs review", variant: "watch" as const, icon: AlertTriangle },
};

export function ImportPreviewTable({
  preview,
  onResolve,
}: {
  preview: ImportPreview;
  onResolve: (row: ImportRow) => void;
}) {
  const rows = preview.rows.slice(0, 120);

  return (
    <section className="overflow-hidden rounded-card border border-border bg-card shadow-soft">
      <div className="flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
              Row preview
            </h2>
            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-muted">
              Step 3
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            Showing {rows.length} of {preview.total_rows} parsed rows
            {preview.rows_truncated ? " · commit will use the full file" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="healthy">{preview.summary.new} new</Badge>
          <Badge variant="neutral">{preview.summary.duplicates} duplicate</Badge>
          {preview.summary.conflicts ? (
            <Badge variant="danger">{preview.summary.conflicts} conflict</Badge>
          ) : null}
          {preview.summary.needs_review ? (
            <Badge variant="watch">{preview.summary.needs_review} review</Badge>
          ) : null}
        </div>
      </div>

      <div className="max-h-[560px] overflow-auto">
        <table className="w-full min-w-[880px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-border text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
              <th className="px-4 py-2.5 text-left sm:px-6">Row</th>
              <th className="px-2 py-2.5 text-left">Status</th>
              <th className="px-2 py-2.5 text-left">Date</th>
              <th className="px-2 py-2.5 text-left">Type</th>
              <th className="px-2 py-2.5 text-left">Security</th>
              <th className="px-2 py-2.5 text-right">Qty</th>
              <th className="px-2 py-2.5 text-right">Price</th>
              <th className="px-2 py-2.5 text-right">Amount</th>
              <th className="px-4 py-2.5 text-right sm:px-6">Attention</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {rows.map((row) => {
              const config = statusConfig[row.status];
              const Icon = config.icon;
              return (
                <tr
                  key={row.row_number}
                  className={cn(
                    "align-top transition-colors hover:bg-surface/60",
                    row.status === "needs_review" && "bg-watch-soft/20",
                    row.status === "conflict" && "bg-danger-soft/25",
                    row.status === "duplicate" && "opacity-65",
                  )}
                >
                  <td className="numeric px-4 py-3 text-[10.5px] text-muted-2 sm:px-6">
                    {row.row_number}
                  </td>
                  <td className="px-2 py-3">
                    <Badge variant={config.variant} className="gap-1">
                      <Icon />
                      {config.label}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-[11px] text-muted">
                    {formatDate(row.trade_date, { year: undefined })}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-[11px] font-medium text-foreground-soft">
                    {row.type ? actionLabel(row.type) : "—"}
                  </td>
                  <td className="px-2 py-3">
                    <div className="text-[11px] font-medium text-foreground">
                      {cashTypes.has(row.type ?? "")
                        ? "Cash"
                        : row.instrument?.ticker ?? row.ticker ?? row.isin ?? "Unmatched"}
                    </div>
                    <div className="max-w-44 truncate text-[9.5px] text-muted">
                      {cashTypes.has(row.type ?? "")
                        ? "No security required"
                        : row.instrument?.name ?? row.name ?? "No security resolved"}
                    </div>
                  </td>
                  <td className="numeric px-2 py-3 text-right text-[11px] text-muted">
                    {row.quantity ? formatShares(row.quantity) : "—"}
                  </td>
                  <td className="numeric px-2 py-3 text-right text-[11px] text-muted">
                    {row.price
                      ? new Intl.NumberFormat("nb-NO", {
                          maximumFractionDigits: 2,
                        }).format(Number(row.price))
                      : "—"}
                    <span className="ml-1 text-[9px] text-muted-2">{row.currency}</span>
                  </td>
                  <td className="numeric px-2 py-3 text-right text-[11px] font-medium text-foreground-soft">
                    {row.total
                      ? new Intl.NumberFormat("nb-NO", {
                          maximumFractionDigits: 2,
                        }).format(Number(row.total))
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-right sm:px-6">
                    {row.issues.length ? (
                      <div className="max-w-52">
                        <p className="text-[10px] leading-relaxed text-watch">
                          {row.issues[0]}
                        </p>
                        {row.issues.some((issue) =>
                          issue.toLowerCase().includes("no matching instrument"),
                        ) ? (
                          <Button
                            size="sm"
                            variant="soft"
                            className="mt-1.5 h-6 px-2 text-[10px]"
                            onClick={() => onResolve(row)}
                          >
                            Resolve <ArrowUpRight className="size-2.5" />
                          </Button>
                        ) : null}
                      </div>
                    ) : row.warnings.length ? (
                      <p className="ml-auto max-w-52 text-[9.5px] leading-relaxed text-muted-2">
                        {row.warnings[0]}
                      </p>
                    ) : (
                      <Check className="ml-auto size-3.5 text-healthy/70" />
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-6 py-12 text-center text-[12px] text-muted">
                  No transaction rows were detected. Check the header row and mapping.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
