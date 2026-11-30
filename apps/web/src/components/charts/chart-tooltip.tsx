"use client";

import { usePrivacy } from "@/providers/privacy-provider";
import { cn, formatNOK } from "@/lib/utils";

type TooltipEntry = {
  value?: number | string;
  dataKey?: string | number;
  name?: string | number;
  color?: string;
  payload?: Record<string, unknown>;
};

export function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
  className,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  valueFormatter?: (value: number, entry: TooltipEntry) => string;
  labelFormatter?: (label: string | number) => string;
  className?: string;
}) {
  const { hidden } = usePrivacy();
  if (!active || !payload?.length) return null;
  return (
    <div
      className={cn(
        "min-w-36 rounded-xl border border-border bg-card/95 px-3 py-2.5 shadow-float backdrop-blur-md",
        className,
      )}
    >
      {label !== undefined ? (
        <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-muted-2">
          {labelFormatter ? labelFormatter(label) : String(label)}
        </div>
      ) : null}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const numeric =
            typeof entry.value === "string" ? Number.parseFloat(entry.value) : entry.value;
          return (
            <div
              key={`${entry.dataKey ?? index}`}
              className="flex items-center justify-between gap-5 text-[11.5px]"
            >
              <span className="flex items-center gap-1.5 text-muted">
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: entry.color ?? "var(--accent)" }}
                />
                {entry.name ?? entry.dataKey}
              </span>
              <span className="numeric font-medium text-foreground">
                {hidden
                  ? "••••"
                  : valueFormatter
                    ? valueFormatter(numeric ?? 0, entry)
                    : formatNOK(numeric ?? 0, { decimals: 0 })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
