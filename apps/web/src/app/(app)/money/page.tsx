"use client";

import { Check, Loader2, Plus, Target, Trash2, Wallet, X } from "lucide-react";
import { useState } from "react";

import { ErrorState } from "@/components/common/error-state";
import { Money } from "@/components/common/money";
import {
  CategoryDialog,
  Insights,
  MonthView,
  SavingsCard,
  YearGrid,
} from "@/components/simple/budget";
import { WealthChart } from "@/components/simple/wealth-chart";
import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import {
  simpleApi,
  useBudget,
  useMoney,
  useMoneyMutation,
  type BudgetCategory,
  type CategoryInput,
  type MoneyGoal,
  type MoneyPayload,
} from "@/lib/simple-api";
import { cn, formatPercent, parseNumber } from "@/lib/utils";

function Stat({
  label,
  children,
  hint,
  accent,
}: {
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <Card className={cn("p-4 sm:p-5", accent && "border-accent/25 bg-accent-soft/50")}>
      <div className="text-muted text-[11px] font-medium">{label}</div>
      <div className="text-foreground mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[24px]">
        {children}
      </div>
      {hint ? <div className="text-muted-2 mt-1 text-[11px] leading-snug">{hint}</div> : null}
    </Card>
  );
}

const goalStatus: Record<MoneyGoal["status"], { label: string; className: string }> = {
  reached: { label: "Reached", className: "bg-healthy-soft text-healthy" },
  on_track: { label: "On track", className: "bg-healthy-soft text-healthy" },
  behind: { label: "Behind", className: "bg-watch-soft text-watch" },
  missed: { label: "Missed", className: "bg-danger-soft text-danger" },
};

function Goals({ data }: { data: MoneyPayload }) {
  const [adding, setAdding] = useState(false);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear));
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");
  const save = useMoneyMutation(simpleApi.saveGoal);
  const remove = useMoneyMutation(simpleApi.deleteGoal);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(
      { year: Number(year), target_wealth: target, label },
      {
        onSuccess: () => {
          setAdding(false);
          setTarget("");
          setLabel("");
          setYear(String(Number(year) + 1));
        },
      },
    );
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Target className="text-accent size-4" />
          <h2 className="text-foreground text-[15px] font-semibold tracking-[-0.02em]">
            Total wealth by year
          </h2>
        </div>
        {!adding ? (
          <Button size="sm" variant="soft" onClick={() => setAdding(true)}>
            <Plus /> Add target
          </Button>
        ) : null}
      </div>

      {data.goals.length === 0 && !adding ? (
        <p className="text-muted mt-4 text-[12.5px] leading-relaxed">
          Set how much you want to have in total by the end of a year, for example{" "}
          <span className="text-foreground-soft">100 000 kr by {thisYear + 1}</span>. You&apos;ll
          see what to save each month to get there.
        </p>
      ) : null}

      <ul className="mt-4 space-y-4">
        {data.goals.map((goal) => {
          const status = goalStatus[goal.status];
          const pct = parseNumber(goal.progress);
          return (
            <li key={goal.year}>
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-foreground text-[14px] font-semibold tabular-nums">
                    {goal.year}
                  </span>
                  <span className="text-muted ml-2 text-[12.5px]">
                    <Money value={goal.target_wealth} decimals={0} />
                    {goal.label ? ` · ${goal.label}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
                      status.className,
                    )}
                  >
                    {status.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove.mutate(goal.year)}
                    className="focus-ring text-muted-2 hover:text-danger rounded-full p-1"
                    aria-label={`Delete ${goal.year} goal`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
              <div className="bg-border/70 mt-2 h-2 overflow-hidden rounded-full">
                <div
                  className="bg-accent h-full rounded-full transition-[width] duration-700"
                  style={{ width: `${Math.max(2, pct * 100)}%` }}
                />
              </div>
              <div className="text-muted mt-1.5 flex justify-between text-[11.5px]">
                <span>{formatPercent(pct, { decimals: 0 })} there</span>
                {goal.status === "reached" ? (
                  <span>Done 🎉</span>
                ) : goal.months_left > 0 ? (
                  <span>
                    Save{" "}
                    <Money
                      value={goal.needed_per_month}
                      decimals={0}
                      className="text-foreground font-medium"
                    />{" "}
                    / month · {goal.months_left} months left
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {adding ? (
        <form
          onSubmit={submit}
          className="border-border mt-4 grid gap-3 border-t pt-4 sm:grid-cols-[90px_1fr_1fr_auto] sm:items-end"
        >
          <div>
            <Label htmlFor="g-year">Year</Label>
            <Input
              id="g-year"
              type="number"
              min={thisYear}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="g-target">Total wealth by end of year</Label>
            <Input
              id="g-target"
              inputMode="decimal"
              placeholder="100 000"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="g-label">Name (optional)</Label>
            <Input
              id="g-label"
              placeholder="Buffer, flat, car…"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div className="flex gap-1">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Check />} Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setAdding(false)}
              aria-label="Cancel"
            >
              <X />
            </Button>
          </div>
          {save.isError ? (
            <p className="text-danger text-[12px] sm:col-span-4">{errorMessage(save.error)}</p>
          ) : null}
        </form>
      ) : null}
    </Card>
  );
}

export default function MoneyPage() {
  const money = useMoney();
  const budget = useBudget();
  const [view, setView] = useState<"month" | "year">("month");
  const [month, setMonth] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    open: boolean;
    category: BudgetCategory | null;
    preset?: Partial<CategoryInput> | null;
  }>({
    open: false,
    category: null,
  });
  const data = money.data;
  const plan = budget.data;
  const activeMonth = month ?? plan?.current_month ?? "";
  const current = plan?.months.find((m) => m.month === plan.current_month);

  if (money.isLoading || budget.isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Skeleton className="h-12 w-48" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="rounded-card h-28" />
          ))}
        </div>
        <Skeleton className="rounded-card h-96" />
      </div>
    );
  }
  if (money.isError || !data)
    return <ErrorState error={money.error} onRetry={() => money.refetch()} />;
  if (budget.isError || !plan)
    return <ErrorState error={budget.error} onRetry={() => budget.refetch()} />;

  const rate = data.savings_rate === null ? null : parseNumber(data.savings_rate);
  // With a budget, "this month" comes from the plan so it matches the month view and notes.
  const savedNow = plan.has_data && current ? parseNumber(current.by_type.savings) : null;
  const incomeNow = current ? parseNumber(current.income) : 0;
  const rateNow = savedNow !== null ? (incomeNow > 0 ? savedNow / incomeNow : null) : rate;
  const openCategory = (category: BudgetCategory | null) =>
    setDialog({ open: true, category, preset: null });
  const addForGoal = (preset: Partial<CategoryInput>) =>
    setDialog({ open: true, category: null, preset });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-foreground text-[34px] leading-[1.05] tracking-[-0.02em] sm:text-[40px]">
            Money
          </h1>
          <p className="text-muted mt-2 max-w-xl text-[13.5px] leading-relaxed">
            Your monthly budget, savings pots and how your wealth grows.
          </p>
        </div>
        {plan.has_data ? (
          <Segmented
            options={[
              { value: "month", label: "Month" },
              { value: "year", label: "Year" },
            ]}
            value={view}
            onChange={setView}
          />
        ) : null}
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total wealth" hint="Savings + investments">
          <Money value={data.wealth_now} decimals={0} />
        </Stat>
        <Stat label="Put aside this month" hint="Savings goals, pots + stocks">
          <Money value={savedNow ?? data.avg_saved} decimals={0} />
        </Stat>
        <Stat label="Savings rate" hint="Share of this month's income">
          {rateNow === null ? "–" : formatPercent(rateNow, { decimals: 0 })}
        </Stat>
        <Stat
          label="Leftover this month"
          hint={current && parseNumber(current.leftover) < 0 ? "Over budget" : "Unplanned buffer"}
          accent
        >
          <Money value={current?.leftover ?? 0} decimals={0} />
        </Stat>
      </div>

      {!plan.has_data ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <Wallet className="text-accent size-6" />
          <h2 className="text-foreground text-[16px] font-semibold">Set up your monthly budget</h2>
          <p className="text-muted max-w-sm text-[12.5px]">
            Add what you pay each month: rent, subscriptions, savings pots, debts. Set it once; it
            carries forward automatically.
          </p>
          <Button onClick={() => openCategory(null)}>
            <Plus /> Add first category
          </Button>
        </Card>
      ) : (
        <>
          <Insights items={plan.insights} />
          {view === "month" ? (
            <MonthView
              data={plan}
              month={activeMonth}
              setMonth={setMonth}
              onEditCategory={openCategory}
            />
          ) : (
            <YearGrid data={plan} />
          )}
        </>
      )}

      <SavingsCard data={plan} onAddCategory={addForGoal} onEditCategory={openCategory} />

      <Goals data={data} />

      <Card className="p-5 sm:p-6">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-foreground text-[15px] font-semibold tracking-[-0.02em]">
            Wealth over time
          </h2>
          <div className="text-muted flex items-center gap-3 text-[10.5px]">
            <span className="inline-flex items-center gap-1.5">
              <span className="bg-chart-1 size-2 rounded-full" /> Investments
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="bg-chart-3 size-2 rounded-full" /> Savings
            </span>
          </div>
        </div>
        <p className="text-muted-2 mb-4 text-[11.5px]">
          Savings follow your pots (reset to the real amounts at each balance check); investments
          use real Nordnet prices.
        </p>
        <WealthChart months={data.months} />
      </Card>

      <CategoryDialog
        open={dialog.open}
        category={dialog.category}
        preset={dialog.preset}
        goals={plan.goals}
        currentMonth={activeMonth || plan.current_month}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
    </div>
  );
}
