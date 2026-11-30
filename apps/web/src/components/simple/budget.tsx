"use client";

import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  PartyPopper,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/api";
import {
  budgetApi,
  useBudgetMutation,
  type BudgetCategory,
  type BudgetInsight,
  type BudgetPayload,
  type BudgetType,
  type CategoryInput,
} from "@/lib/simple-api";
import { usePrivacy } from "@/providers/privacy-provider";
import { cn, formatNOK, formatPercent, parseNumber } from "@/lib/utils";

export const typeMeta: Record<BudgetType, { label: string; color: string; dot: string }> = {
  fixed: { label: "Fixed", color: "var(--chart-4)", dot: "bg-chart-4" },
  savings: { label: "Savings", color: "var(--chart-1)", dot: "bg-chart-1" },
  subscription: { label: "Subscriptions", color: "var(--chart-6)", dot: "bg-chart-6" },
  debt: { label: "Debt", color: "var(--danger)", dot: "bg-danger" },
  other: { label: "Other", color: "var(--chart-3)", dot: "bg-chart-3" },
};
const TYPE_ORDER: BudgetType[] = ["fixed", "savings", "subscription", "debt", "other"];

export function monthLabel(key: string | null | undefined, style: "long" | "short" = "short") {
  if (!key) return "";
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: style,
    year: style === "long" ? "numeric" : "2-digit",
  }).format(new Date(y ?? 2000, (m ?? 1) - 1, 1, 12));
}

/* ------------------------------------------------------------------ amount editor */

function AmountEditor({
  value,
  month,
  label,
  onSave,
  onClose,
}: {
  value: string;
  month: string;
  label: string;
  onSave: (amount: string, scope: "month" | "onward") => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(String(parseNumber(value) || ""));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <motion.div
      initial={{ opacity: 0, y: -4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-2xl border border-border bg-card p-3 shadow-float"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="mb-2 text-[11px] text-muted">
        {label} · {monthLabel(month, "long")}
      </div>
      <Input
        ref={ref}
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSave(draft || "0", "month")}
        className="h-9 text-right tabular-nums"
      />
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => onSave(draft || "0", "month")}>
          Only this month
        </Button>
        <Button size="sm" onClick={() => onSave(draft || "0", "onward")}>
          From now on
        </Button>
      </div>
    </motion.div>
  );
}

function EditableAmount({
  value,
  month,
  label,
  overridden,
  onSave,
  className,
  muted,
}: {
  value: string;
  month: string;
  label: string;
  overridden?: boolean;
  onSave: (amount: string, scope: "month" | "onward") => void;
  className?: string;
  muted?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { hidden } = usePrivacy();
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const n = parseNumber(value);
  return (
    <div ref={wrap} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "focus-ring rounded-lg px-1.5 py-0.5 tabular-nums transition-colors hover:bg-accent-soft hover:text-accent",
          n === 0 || muted ? "text-muted-2" : "text-foreground",
          overridden && "underline decoration-dotted decoration-muted-2 underline-offset-4",
          className,
        )}
        title={overridden ? "Changed for this month only" : "Click to change"}
      >
        {hidden ? "••••" : n === 0 ? "–" : formatNOK(n, { decimals: 0 }).replace(/\s?kr$/, "")}
      </button>
      <AnimatePresence>
        {open ? (
          <AmountEditor
            value={value}
            month={month}
            label={label}
            onClose={() => setOpen(false)}
            onSave={(amount, scope) => {
              onSave(amount, scope);
              setOpen(false);
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ insights */

const insightStyle: Record<BudgetInsight["tone"], { icon: typeof Info; cls: string }> = {
  good: { icon: PartyPopper, cls: "text-healthy bg-healthy-soft" },
  info: { icon: Info, cls: "text-info bg-info-soft" },
  warn: { icon: TrendingUp, cls: "text-watch bg-watch-soft" },
  bad: { icon: AlertTriangle, cls: "text-danger bg-danger-soft" },
};

export function Insights({ items }: { items: BudgetInsight[] }) {
  if (!items.length) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => {
        const style = insightStyle[item.tone];
        return (
          <Card key={item.title} className="flex gap-3 p-4">
            <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", style.cls)}>
              <style.icon className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold leading-snug text-foreground">{item.title}</div>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{item.body}</p>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ month view */

export function MonthView({
  data,
  month,
  setMonth,
  onEditCategory,
}: {
  data: BudgetPayload;
  month: string;
  setMonth: (m: string) => void;
  onEditCategory: (c: BudgetCategory | null) => void;
}) {
  const cell = useBudgetMutation(budgetApi.setCell);
  const idx = data.months.findIndex((m) => m.month === month);
  const info = data.months[idx];
  if (!info) return null;
  const income = parseNumber(info.income);
  const allocated = parseNumber(info.allocated);
  const leftover = parseNumber(info.leftover);

  const groups = TYPE_ORDER.map((type) => ({
    type,
    rows: data.categories.filter(
      (c) => c.type === type && (parseNumber(c.values[month]) > 0 || (!c.end || c.end >= month) && (!c.start || c.start <= month)),
    ),
  })).filter((g) => g.rows.length > 0);

  const save = (categoryId: string) => (amount: string, scope: "month" | "onward") =>
    cell.mutate({ category_id: categoryId, month, amount, scope });

  return (
    <Card className="overflow-visible p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="iconSm"
            onClick={() => idx > 0 && setMonth(data.months[idx - 1]!.month)}
            disabled={idx <= 0}
            aria-label="Previous month"
          >
            <ChevronLeft />
          </Button>
          <div className="min-w-[150px] text-center">
            <div className="text-[16px] font-semibold tracking-[-0.02em] text-foreground">
              {monthLabel(month, "long")}
            </div>
            <div className="text-[10.5px] text-muted-2">
              {info.is_current ? "This month" : info.is_past ? "What happened" : "Plan"}
            </div>
          </div>
          <Button
            variant="ghost"
            size="iconSm"
            onClick={() => idx < data.months.length - 1 && setMonth(data.months[idx + 1]!.month)}
            disabled={idx >= data.months.length - 1}
            aria-label="Next month"
          >
            <ChevronRight />
          </Button>
        </div>
        <Button size="sm" variant="soft" onClick={() => onEditCategory(null)}>
          <Plus /> Category
        </Button>
      </div>

      <div className="grid gap-px bg-border sm:grid-cols-3">
        <div className="bg-card px-5 py-4 sm:px-6">
          <div className="text-[11px] text-muted">Income</div>
          <div className="mt-1 text-[20px] font-semibold tracking-[-0.03em]">
            <EditableAmount
              value={info.income}
              month={month}
              label="Income"
              overridden={info.income_overridden}
              onSave={save("income")}
              className="-ml-1.5"
            />
          </div>
        </div>
        <div className="bg-card px-5 py-4 sm:px-6">
          <div className="text-[11px] text-muted">Planned</div>
          <div className="mt-1 text-[20px] font-semibold tabular-nums tracking-[-0.03em] text-foreground">
            <Money value={allocated} decimals={0} />
          </div>
        </div>
        <div className={cn("px-5 py-4 sm:px-6", leftover < 0 ? "bg-danger-soft" : "bg-card")}>
          <div className="text-[11px] text-muted">Leftover</div>
          <div
            className={cn(
              "mt-1 text-[20px] font-semibold tabular-nums tracking-[-0.03em]",
              leftover < 0 ? "text-danger" : "text-healthy",
            )}
          >
            <Money value={leftover} decimals={0} />
          </div>
        </div>
      </div>

      {income > 0 ? (
        <div className="px-5 pt-4 sm:px-6">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-border/60">
            {TYPE_ORDER.map((type) => {
              const v = parseNumber(info.by_type[type]);
              if (v <= 0) return null;
              return (
                <div
                  key={type}
                  className="h-full transition-[width] duration-500"
                  style={{ width: `${(v / Math.max(income, allocated)) * 100}%`, background: typeMeta[type].color }}
                  title={`${typeMeta[type].label}: ${formatNOK(v, { decimals: 0 })}`}
                />
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-muted">
            {TYPE_ORDER.filter((t) => parseNumber(info.by_type[t]) > 0).map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", typeMeta[t].dot)} />
                {typeMeta[t].label} {formatPercent(parseNumber(info.by_type[t]) / income, { decimals: 0 })}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="divide-y divide-border px-2 pb-2 pt-3 sm:px-3">
        {groups.map((group) => {
          const subtotal = group.rows.reduce((s, c) => s + parseNumber(c.values[month]), 0);
          return (
            <section key={group.type} className="py-2">
              <div className="flex items-center justify-between px-3 py-1.5">
                <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  <span className={cn("size-2 rounded-full", typeMeta[group.type].dot)} />
                  {typeMeta[group.type].label}
                </span>
                <span className="text-[12px] font-medium tabular-nums text-foreground-soft">
                  <Money value={subtotal} decimals={0} />
                </span>
              </div>
              <ul>
                {group.rows.map((c) => (
                  <li
                    key={c.id}
                    className="group flex items-center gap-2 rounded-xl px-3 py-1.5 transition-colors hover:bg-surface"
                  >
                    <button
                      type="button"
                      onClick={() => onEditCategory(c)}
                      className="focus-ring flex min-w-0 flex-1 items-center gap-2 rounded text-left"
                    >
                      <span className="truncate text-[13px] text-foreground">{c.name}</span>
                      {c.invest ? (
                        <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-accent">
                          Ideas
                        </span>
                      ) : null}
                      {c.goal?.target ? (
                        <span className="text-[10.5px] text-muted-2">
                          {formatPercent(c.goal.progress ?? 0, { decimals: 0 })} of goal
                        </span>
                      ) : null}
                      {c.debt?.paid_off_after && c.debt.paid_off_after >= month && parseNumber(c.values[month]) > 0 ? (
                        <span className="text-[10.5px] text-muted-2">done after {monthLabel(c.debt.paid_off_after)}</span>
                      ) : null}
                      <Pencil className="size-3 shrink-0 text-muted-2 opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                    <EditableAmount
                      value={c.values[month] ?? "0"}
                      month={month}
                      label={c.name}
                      overridden={c.overridden.includes(month)}
                      onSave={save(c.id)}
                      className="text-[13px]"
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {cell.isError ? <p className="px-6 pb-4 text-[12px] text-danger">{errorMessage(cell.error)}</p> : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ year grid */

export function YearGrid({ data }: { data: BudgetPayload }) {
  const cell = useBudgetMutation(budgetApi.setCell);
  const years = useMemo(() => Array.from(new Set(data.months.map((m) => m.month.slice(0, 4)))), [data.months]);
  const [year, setYear] = useState(data.current_month.slice(0, 4));
  const months = data.months.filter((m) => m.month.startsWith(year));
  const rows = TYPE_ORDER.flatMap((type) => data.categories.filter((c) => c.type === type))
    .filter((c) => months.some((m) => parseNumber(c.values[m.month]) > 0));

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5 sm:px-6">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">Year plan</h2>
        <div className="flex items-center gap-1">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              className={cn(
                "focus-ring rounded-full px-3 py-1 text-[12px] font-medium transition-colors",
                y === year ? "bg-accent text-accent-foreground" : "text-muted hover:bg-surface",
              )}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[12px]">
          <thead>
            <tr className="text-[10.5px] uppercase tracking-[0.06em] text-muted-2">
              <th className="sticky left-0 z-10 bg-card px-4 py-2 text-left font-medium">Category</th>
              {months.map((m) => (
                <th
                  key={m.month}
                  className={cn("px-1.5 py-2 text-right font-medium", m.is_current && "bg-accent-soft text-accent")}
                >
                  {monthLabel(m.month).split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-border/70">
                <td className="sticky left-0 z-10 max-w-[170px] truncate bg-card px-4 py-1">
                  <span className="inline-flex items-center gap-2">
                    <span className={cn("size-1.5 shrink-0 rounded-full", typeMeta[c.type].dot)} />
                    <span className="truncate text-foreground-soft">{c.name}</span>
                  </span>
                </td>
                {months.map((m) => (
                  <td key={m.month} className={cn("px-0.5 py-0.5 text-right", m.is_current && "bg-accent-soft/50", m.is_past && "opacity-70")}>
                    <EditableAmount
                      value={c.values[m.month] ?? "0"}
                      month={m.month}
                      label={c.name}
                      overridden={c.overridden.includes(m.month)}
                      onSave={(amount, scope) => cell.mutate({ category_id: c.id, month: m.month, amount, scope })}
                    />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-border font-medium">
              <td className="sticky left-0 z-10 bg-card px-4 py-2 text-foreground">Planned</td>
              {months.map((m) => (
                <td key={m.month} className={cn("px-2 py-2 text-right tabular-nums", m.is_current && "bg-accent-soft/50")}>
                  <Money value={m.allocated} decimals={0} />
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/70">
              <td className="sticky left-0 z-10 bg-card px-4 py-1 text-foreground">Income</td>
              {months.map((m) => (
                <td key={m.month} className={cn("px-0.5 py-0.5 text-right", m.is_current && "bg-accent-soft/50")}>
                  <EditableAmount
                    value={m.income}
                    month={m.month}
                    label="Income"
                    overridden={m.income_overridden}
                    onSave={(amount, scope) => cell.mutate({ category_id: "income", month: m.month, amount, scope })}
                  />
                </td>
              ))}
            </tr>
            <tr className="border-t border-border/70 font-semibold">
              <td className="sticky left-0 z-10 bg-card px-4 py-2 text-foreground">Leftover</td>
              {months.map((m) => {
                const v = parseNumber(m.leftover);
                return (
                  <td
                    key={m.month}
                    className={cn(
                      "px-2 py-2 text-right tabular-nums",
                      v < 0 ? "bg-danger-soft text-danger" : "text-healthy",
                      m.is_current && v >= 0 && "bg-accent-soft/50",
                    )}
                  >
                    <Money value={v} decimals={0} />
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-5 py-2.5 text-[11px] text-muted-2 sm:px-6">
        Click any amount to change it for one month or from that month on. Dotted amounts differ
        from the usual.
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------ savings goals */

function BalanceDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: BudgetPayload;
}) {
  const pots = data.categories.filter((c) => c.type === "savings" && !c.invest);
  const save = useBudgetMutation(budgetApi.setCheckpoint);
  const [values, setValues] = useState<Record<string, string>>({});
  const [other, setOther] = useState("");

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(pots.map((p) => [p.id, String(parseNumber(p.goal?.saved) || "")])));
    setOther(String(parseNumber(data.checkpoint?.other) || ""));
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const expected = pots.reduce((sum, p) => sum + parseNumber(p.goal?.saved), 0) + parseNumber(data.checkpoint?.other);
  const actual = pots.reduce((sum, p) => sum + parseNumber(values[p.id]), 0) + parseNumber(other);
  const diff = actual - expected;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6">
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">What do you really have?</DialogTitle>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
          Check your bank and type what&apos;s in each pot today. Past months stay as they were; from
          now on everything counts from these amounts.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ balances: values, other: other || "0" }, { onSuccess: () => onOpenChange(false) });
          }}
          className="mt-4 space-y-3"
        >
          {pots.map((p) => (
            <div key={p.id} className="grid grid-cols-[1fr_140px] items-center gap-3">
              <Label htmlFor={`b-${p.id}`} className="mb-0 truncate">
                {p.name}
              </Label>
              <Input
                id={`b-${p.id}`}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={values[p.id] ?? ""}
                placeholder="0"
                onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
              />
            </div>
          ))}
          <div className="grid grid-cols-[1fr_140px] items-center gap-3">
            <Label htmlFor="b-other" className="mb-0">
              Other savings <span className="text-muted-2">(not in a pot)</span>
            </Label>
            <Input
              id="b-other"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={other}
              placeholder="0"
              onChange={(e) => setOther(e.target.value)}
            />
          </div>
          <div className="mt-2 space-y-1 rounded-2xl bg-surface px-4 py-3 text-[12.5px]">
            <div className="flex justify-between text-muted">
              <span>The plan says</span>
              <span className="tabular-nums">{formatNOK(expected, { decimals: 0 })}</span>
            </div>
            <div className="flex justify-between font-semibold text-foreground">
              <span>You really have</span>
              <span className="tabular-nums">{formatNOK(actual, { decimals: 0 })}</span>
            </div>
            {Math.abs(diff) >= 1 ? (
              <div className={cn("flex justify-between", diff < 0 ? "text-watch" : "text-healthy")}>
                <span>{diff < 0 ? "Spent outside the plan" : "More than planned"}</span>
                <span className="tabular-nums">{formatNOK(Math.abs(diff), { decimals: 0 })}</span>
              </div>
            ) : null}
          </div>
          {save.isError ? <p className="text-[12px] text-danger">{errorMessage(save.error)}</p> : null}
          <div className="flex justify-end pt-1">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Check />} Save balances
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SavingsGoals({ data, onEdit }: { data: BudgetPayload; onEdit: (c: BudgetCategory) => void }) {
  const [balanceOpen, setBalanceOpen] = useState(false);
  const goals = data.categories.filter((c) => c.type === "savings" && !c.invest);
  if (!goals.length) return null;
  const total = goals.reduce((sum, c) => sum + parseNumber(c.goal?.saved), 0) + parseNumber(data.checkpoint?.other);
  const checked = data.checkpoint
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(data.checkpoint.date))
    : null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-accent" />
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">Savings pots</h2>
        </div>
        <Button size="sm" variant="soft" onClick={() => setBalanceOpen(true)}>
          <Check /> Update balances
        </Button>
      </div>
      <div className="mb-4 text-[12px] text-muted">
        <span className="font-semibold tabular-nums text-foreground">
          <Money value={total} decimals={0} />
        </span>{" "}
        in total ·{" "}
        {checked ? `checked ${checked}, plus what you've saved since` : "estimated from the plan, not checked yet"}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {goals.map((c) => {
          const g = c.goal;
          const pct = g?.progress ? parseNumber(g.progress) : null;
          return (
            <li key={c.id}>
              <button type="button" onClick={() => onEdit(c)} className="focus-ring group block w-full rounded-xl text-left">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13px] font-medium text-foreground">{c.name}</span>
                  <span className="text-[12px] tabular-nums text-foreground-soft">
                    <Money value={g?.saved ?? 0} decimals={0} />
                    {g?.target ? (
                      <span className="text-muted-2">
                        {" "}
                        / <Money value={g.target} decimals={0} />
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/70">
                  <div
                    className="h-full rounded-full bg-chart-1 transition-[width] duration-700"
                    style={{
                      width: `${pct === null ? (parseNumber(g?.saved) > 0 ? 100 : 0) : Math.max(2, pct * 100)}%`,
                      opacity: pct === null ? 0.25 : 1,
                    }}
                  />
                </div>
                <div className="mt-1 text-[11px] text-muted-2">
                  {g?.target
                    ? g.eta
                      ? g.eta <= data.current_month
                        ? "Reached 🎉"
                        : `Reached in ${monthLabel(g.eta, "long")}${g.target_date ? (g.on_track ? " · on track" : ` · needs ${formatNOK(g.needed_per_month ?? 0, { decimals: 0 })}/mo`) : ""}`
                      : "Not reached with the current plan"
                    : (
                      <span className="group-hover:text-accent">
                        +{formatNOK(c.amount, { decimals: 0 })} / month · tap to set a target
                      </span>
                    )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      {data.checkpoint && parseNumber(data.checkpoint.other) > 0 ? (
        <div className="mt-4 flex justify-between border-t border-border pt-3 text-[12px] text-muted">
          <span>Other savings</span>
          <Money value={data.checkpoint.other} decimals={0} />
        </div>
      ) : null}
      <BalanceDialog open={balanceOpen} onOpenChange={setBalanceOpen} data={data} />
    </Card>
  );
}

/* ------------------------------------------------------------------ category dialog */

export function CategoryDialog({
  open,
  category,
  currentMonth,
  onOpenChange,
}: {
  open: boolean;
  category: BudgetCategory | null;
  currentMonth: string;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useBudgetMutation(budgetApi.saveCategory);
  const remove = useBudgetMutation(budgetApi.deleteCategory);
  const [form, setForm] = useState<CategoryInput>({ name: "", type: "fixed", amount: "" });

  useEffect(() => {
    if (!open) return;
    setForm(
      category
        ? {
            id: category.id,
            name: category.name,
            type: category.type,
            amount: String(parseNumber(category.amount)),
            start: category.start,
            end: category.end,
            invest: category.invest,
            target: category.target ? String(parseNumber(category.target)) : "",
            target_date: category.target_date,
            start_balance: String(parseNumber(category.start_balance) || ""),
            debt_balance: category.debt_balance ? String(parseNumber(category.debt_balance)) : "",
          }
        : { name: "", type: "fixed", amount: "", start: currentMonth, end: null },
    );
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, category, currentMonth]);

  const set = <K extends keyof CategoryInput>(key: K, value: CategoryInput[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(form, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6">
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
          {category ? `Edit ${category.name}` : "New category"}
        </DialogTitle>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="c-name">Name</Label>
            <Input id="c-name" value={form.name} onChange={(e) => set("name", e.target.value)} required />
          </div>
          <div>
            <Label>Type</Label>
            <div className="flex flex-wrap gap-1.5">
              {TYPE_ORDER.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set("type", t)}
                  className={cn(
                    "focus-ring inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
                    form.type === t ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:border-border-strong",
                  )}
                >
                  <span className={cn("size-2 rounded-full", typeMeta[t].dot)} />
                  {typeMeta[t].label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="c-amount">Per month</Label>
              <Input id="c-amount" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0" />
            </div>
            <div>
              <Label htmlFor="c-start">From</Label>
              <Input id="c-start" type="month" value={form.start ?? ""} onChange={(e) => set("start", e.target.value || null)} />
            </div>
            <div>
              <Label htmlFor="c-end">Until</Label>
              <Input id="c-end" type="month" value={form.end ?? ""} onChange={(e) => set("end", e.target.value || null)} />
            </div>
          </div>

          {form.type === "savings" ? (
            <div className="space-y-3 rounded-2xl bg-surface p-3.5">
              <label className="flex items-center justify-between gap-3 text-[12.5px] text-foreground-soft">
                <span>
                  This is my stock investing
                  <span className="block text-[11px] text-muted-2">Used as the monthly amount on Ideas</span>
                </span>
                <Switch checked={!!form.invest} onCheckedChange={(v) => set("invest", v)} />
              </label>
              {!form.invest ? (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="c-target">Target</Label>
                    <Input id="c-target" inputMode="decimal" value={form.target ?? ""} onChange={(e) => set("target", e.target.value)} placeholder="e.g. 30 000" />
                  </div>
                  <div>
                    <Label htmlFor="c-tdate">By</Label>
                    <Input id="c-tdate" type="month" value={form.target_date ?? ""} onChange={(e) => set("target_date", e.target.value || null)} />
                  </div>
                  <div>
                    <Label htmlFor="c-bal">Had before</Label>
                    <Input id="c-bal" inputMode="decimal" value={form.start_balance ?? ""} onChange={(e) => set("start_balance", e.target.value)} placeholder="0" />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {form.type === "debt" ? (
            <div className="rounded-2xl bg-surface p-3.5">
              <Label htmlFor="c-debt">Still owed today (optional)</Label>
              <Input id="c-debt" inputMode="decimal" value={form.debt_balance ?? ""} onChange={(e) => set("debt_balance", e.target.value)} placeholder="e.g. 12 000" />
              <p className="mt-1.5 text-[11px] text-muted-2">Payments stop automatically once it&apos;s paid off.</p>
            </div>
          ) : null}

          {save.isError ? <p className="text-[12px] text-danger">{errorMessage(save.error)}</p> : null}
          <div className="flex items-center justify-between gap-2 pt-1">
            {category ? (
              <Button
                type="button"
                variant="ghost"
                className="text-danger"
                onClick={() => remove.mutate(category.id, { onSuccess: () => onOpenChange(false) })}
              >
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Check />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
