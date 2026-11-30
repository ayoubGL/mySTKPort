"use client";

import { useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { Segmented } from "@/components/ui/segmented";
import type { IncomeProjection } from "@/lib/api";
import { formatNOK, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

type PayoutMode = "reinvested" | "paid_out";

const colors = {
  low: "var(--chart-2)",
  base: "var(--chart-1)",
  high: "var(--chart-3)",
};

export function IncomeScenarioChart({ projection }: { projection: IncomeProjection }) {
  const [mode, setMode] = useState<PayoutMode>("reinvested");
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();

  const data = useMemo(() => {
    const years = projection.scenarios.base?.[mode] ?? [];
    return years.map((row, index) => ({
      calendarYear: row.calendar_year,
      label: String(row.calendar_year),
      low: parseNumber(projection.scenarios.low?.[mode]?.[index]?.monthly_income_nok ?? 0),
      base: parseNumber(projection.scenarios.base?.[mode]?.[index]?.monthly_income_nok ?? 0),
      high: parseNumber(projection.scenarios.high?.[mode]?.[index]?.monthly_income_nok ?? 0),
    }));
  }, [mode, projection.scenarios]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 text-[10px] text-muted">
          {(["low", "base", "high"] as const).map((scenario) => (
            <span key={scenario} className="inline-flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 rounded-full"
                style={{ backgroundColor: colors[scenario] }}
              />
              {projection.labels[scenario] ?? scenario}
            </span>
          ))}
        </div>
        <Segmented<PayoutMode>
          value={mode}
          onChange={setMode}
          size="sm"
          options={[
            { value: "reinvested", label: "Reinvested" },
            { value: "paid_out", label: "Paid out" },
          ]}
        />
      </div>
      <figure
        className="relative h-[255px]"
        aria-label="Projected monthly dividend income under low, base and high growth scenarios"
      >
        {hidden ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/35 backdrop-blur-[7px]">
            <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Amounts hidden
            </span>
          </div>
        ) : null}
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={26}
              tick={{ fontSize: 10 }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={54}
              tickFormatter={(value: number) => formatNOK(value, { decimals: 0, compact: true })}
            />
            <Tooltip
              cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 4" }}
              content={({ active, payload, label }) => (
                <ChartTooltip
                  active={active}
                  payload={payload as never}
                  label={label}
                  valueFormatter={(value) => `${formatNOK(value, { decimals: 0 })} / mo`}
                />
              )}
            />
            <Line
              type="monotone"
              dataKey="low"
              name="Low growth"
              stroke={colors.low}
              strokeWidth={1.4}
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={!reducedMotion}
            />
            <Line
              type="monotone"
              dataKey="high"
              name="High growth"
              stroke={colors.high}
              strokeWidth={1.4}
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={!reducedMotion}
            />
            <Line
              type="monotone"
              dataKey="base"
              name="Base growth"
              stroke={colors.base}
              strokeWidth={2.3}
              dot={false}
              isAnimationActive={!reducedMotion}
            />
          </LineChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}
