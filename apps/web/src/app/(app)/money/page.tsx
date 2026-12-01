"use client";

import {
  Check,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { motion } from "motion/react";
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
  type WealthMeasure,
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

const measureMeta: Record<
  WealthMeasure,
  { label: string; short: string; dot: string; icon: typeof Wallet }
> = {
  total: { label: "Cash + investing", short: "Both", dot: "bg-accent", icon: Layers },
  cash: { label: "Cash only", short: "Cash", dot: "bg-chart-3", icon: Wallet },
  investing: { label: "Investing only", short: "Investing", dot: "bg-chart-1", icon: TrendingUp },
};

/** Total wealth, split into cash and investing. */
function WealthStat({ data }: { data: MoneyPayload }) {
  const wealth = parseNumber(data.wealth_now);
  const cash = parseNumber(data.cash_savings_now);
  const investing = wealth - cash;
  const cashShare = wealth > 0 ? Math.max(0, Math.min(1, cash / wealth)) : 0;
  const rows = [
    { label: "Cash", value: cash, dot: "bg-chart-3" },
    { label: "Investing", value: investing, dot: "bg-chart-1" },
  ];
  return (
    <Card className="p-4 sm:p-5">
      <div className="text-muted text-[11px] font-medium">Total wealth</div>
      <div className="text-foreground mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[24px]">
        <Money value={wealth} decimals={0} />
      </div>
      <div className="bg-border/60 mt-2.5 flex h-1.5 overflow-hidden rounded-full">
        <motion.div
          className="bg-chart-3 h-full"
          initial={{ width: 0 }}
          animate={{ width: `${cashShare * 100}%` }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.div
          className="bg-chart-1 h-full"
          initial={{ width: 0 }}
          animate={{ width: `${(1 - cashShare) * 100}%` }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <div className="mt-2 space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-1.5 text-[11.5px]">
            <span className={cn("size-1.5 rounded-full", row.dot)} />
            <span className="text-muted">{row.label}</span>
            <span className="text-foreground-soft ml-auto font-medium tabular-nums">
              <Money value={row.value} decimals={0} />
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}

type TargetDraft = { year: string; target: string; label: string; measure: WealthMeasure };

function Goals({ data }: { data: MoneyPayload }) {
  const thisYear = new Date().getFullYear();
  const blank = (): TargetDraft => ({
    year: String(Math.max(thisYear, ...data.goals.map((g) => g.year + 1))),
    target: "",
    label: "",
    measure: "total",
  });
  const [draft, setDraft] = useState<TargetDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const save = useMoneyMutation(simpleApi.saveGoal);
  const remove = useMoneyMutation(simpleApi.deleteGoal);

  const open = (goal?: MoneyGoal) => {
    save.reset();
    setEditingId(goal?.id ?? null);
    setDraft(
      goal
        ? {
            year: String(goal.year),
            target: String(parseNumber(goal.target_wealth)),
            label: goal.label,
            measure: goal.measure,
          }
        : blank(),
    );
  };
  const close = () => {
    setDraft(null);
    setEditingId(null);
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    save.mutate(
      {
        year: Number(draft.year),
        target_wealth: draft.target,
        label: draft.label,
        measure: draft.measure,
        replaces: editingId,
      },
      { onSuccess: close },
    );
  };

  const form = draft ? (
    <motion.form
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      onSubmit={submit}
      className="bg-surface/70 border-border mt-4 space-y-3 rounded-2xl border p-4"
    >
      <div className="grid gap-3 sm:grid-cols-[90px_1fr_1fr]">
        <div>
          <Label htmlFor="g-year">Year</Label>
          <Input
            id="g-year"
            type="number"
            min={thisYear}
            value={draft.year}
            onChange={(e) => setDraft({ ...draft, year: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="g-target">Amount by the end of the year</Label>
          <Input
            id="g-target"
            inputMode="decimal"
            placeholder="100 000"
            value={draft.target}
            onChange={(e) => setDraft({ ...draft, target: e.target.value })}
            required
            autoFocus
          />
        </div>
        <div>
          <Label htmlFor="g-label">Name (optional)</Label>
          <Input
            id="g-label"
            placeholder="Buffer, flat, freedom…"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-foreground-soft text-[12px] font-medium">Counts</span>
          <Segmented
            size="sm"
            options={(["total", "cash", "investing"] as const).map((m) => ({
              value: m,
              label: measureMeta[m].short,
            }))}
            value={draft.measure}
            onChange={(measure) => setDraft({ ...draft, measure })}
          />
        </div>
        <div className="flex gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={save.isPending || remove.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Check />} Save
          </Button>
        </div>
      </div>
      {save.isError ? <p className="text-danger text-[12px]">{errorMessage(save.error)}</p> : null}
    </motion.form>
  ) : null;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Target className="text-accent size-4" />
          <h2 className="text-foreground text-[15px] font-semibold tracking-[-0.02em]">
            Wealth targets
          </h2>
        </div>
        {!draft ? (
          <Button size="sm" variant="soft" onClick={() => open()}>
            <Plus /> Add target
          </Button>
        ) : null}
      </div>

      {data.goals.length === 0 && !draft ? (
        <p className="text-muted mt-3 text-[12.5px] leading-relaxed">
          How much do you want by the end of a year? For example{" "}
          <span className="text-foreground-soft">100 000 kr in cash by {thisYear + 1}</span>. Count
          cash, investing or both, and see what to put aside each month.
        </p>
      ) : null}

      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {data.goals.map((goal) => {
          if (editingId === goal.id) return null;
          const status = goalStatus[goal.status];
          const meta = measureMeta[goal.measure];
          const pct = parseNumber(goal.progress);
          const target = parseNumber(goal.target_wealth);
          const projectedPct =
            goal.projected && target > 0 ? parseNumber(goal.projected) / target : 0;
          return (
            <li key={goal.id} className="border-border group rounded-2xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => open(goal)}
                  className="focus-ring min-w-0 rounded text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-foreground text-[15px] font-semibold tabular-nums">
                      {goal.year}
                    </span>
                    {goal.label ? (
                      <span className="text-muted truncate text-[12.5px]">{goal.label}</span>
                    ) : null}
                    <Pencil className="text-muted-2 size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <span className="bg-surface text-foreground-soft mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium">
                    <meta.icon className="size-3" />
                    {meta.label}
                  </span>
                </button>
                <div className="flex items-center gap-1">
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
                    onClick={() => remove.mutate(goal.id)}
                    className="focus-ring text-muted-2 hover:text-danger rounded-full p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                    aria-label={`Delete ${goal.year} ${meta.short} target`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between text-[12px]">
                <span className="text-muted">
                  <Money
                    value={goal.current}
                    decimals={0}
                    className="text-foreground font-semibold"
                  />{" "}
                  of <Money value={goal.target_wealth} decimals={0} />
                </span>
                <span className="text-foreground-soft text-[11.5px] font-medium tabular-nums">
                  {formatPercent(pct, { decimals: 0 })}
                </span>
              </div>
              <div className="bg-border/70 relative mt-1.5 h-1.5 overflow-hidden rounded-full">
                {projectedPct > pct ? (
                  <motion.div
                    className={cn("absolute inset-y-0 left-0 rounded-full opacity-25", meta.dot)}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(1, projectedPct) * 100}%` }}
                    transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
                    title="Where your plan gets you"
                  />
                ) : null}
                <motion.div
                  className={cn("absolute inset-y-0 left-0 rounded-full", meta.dot)}
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(2, pct * 100)}%` }}
                  transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              {goal.status === "reached" ? (
                <div className="text-healthy mt-2 text-[12px] font-medium">Reached 🎉</div>
              ) : goal.months_left > 0 ? (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-1.5 text-[10.5px]">
                    <div className="bg-surface rounded-xl px-2.5 py-1.5">
                      <div className="text-muted-2">Needed</div>
                      <div className="text-foreground text-[12.5px] font-semibold tabular-nums">
                        <Money value={goal.needed_per_month} decimals={0} />
                        <span className="text-muted-2 font-normal">/mo</span>
                      </div>
                    </div>
                    <div className="bg-surface rounded-xl px-2.5 py-1.5">
                      <div className="text-muted-2">
                        {goal.pace_source === "plan" ? "Your plan" : "Last 3 months"}
                      </div>
                      <div
                        className={cn(
                          "text-[12.5px] font-semibold tabular-nums",
                          parseNumber(goal.pace_per_month) >= parseNumber(goal.needed_per_month)
                            ? "text-healthy"
                            : "text-watch",
                        )}
                      >
                        <Money value={goal.pace_per_month} decimals={0} />
                        <span className="text-muted-2 font-normal">/mo</span>
                      </div>
                    </div>
                  </div>
                  <p className="text-foreground-soft mt-2.5 text-[11.5px] leading-relaxed">
                    {goal.projected ? (
                      <>
                        Your plan gets you to{" "}
                        <Money value={goal.projected} decimals={0} className="font-semibold" /> by
                        December {goal.year}
                        {parseNumber(goal.short_by) > 0 ? (
                          <>
                            ,{" "}
                            <Money
                              value={goal.short_by}
                              decimals={0}
                              className="text-watch font-semibold"
                            />{" "}
                            short. Put aside about{" "}
                            <Money
                              value={
                                Math.ceil(
                                  parseNumber(goal.short_by) / Math.max(1, goal.months_left) / 100,
                                ) * 100
                              }
                              decimals={0}
                              className="font-semibold"
                            />{" "}
                            more a month to make it.
                          </>
                        ) : (
                          <>. On track ✓</>
                        )}
                      </>
                    ) : (
                      <>
                        {goal.months_left} months left. Add savings to your monthly budget to see
                        where your plan gets you.
                      </>
                    )}
                  </p>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
      {form}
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
        <WealthStat data={data} />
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
