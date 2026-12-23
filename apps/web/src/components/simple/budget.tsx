"use client";

import {
  AlertTriangle,
  Banknote,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  PartyPopper,
  Pencil,
  PiggyBank,
  MoreHorizontal,
  Repeat,
  Plus,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DayCalendar, MonthPicker, Popover, formatIsoDate } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/api";
import {
  budgetApi,
  useBudgetMutation,
  type BudgetCategory,
  type BudgetGoal,
  type BudgetInsight,
  type BudgetPayload,
  type BudgetType,
  type CategoryInput,
  type GoalInput,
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
      className="border-border bg-card shadow-float absolute top-full right-0 z-30 mt-1.5 w-64 rounded-2xl border p-3"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="text-muted mb-2 text-[11px]">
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
          "focus-ring hover:bg-accent-soft hover:text-accent rounded-lg px-1.5 py-0.5 tabular-nums transition-colors",
          n === 0 || muted ? "text-muted-2" : "text-foreground",
          overridden && "decoration-muted-2 underline decoration-dotted underline-offset-4",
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
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-xl",
                style.cls,
              )}
            >
              <style.icon className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="text-foreground text-[13px] leading-snug font-semibold">
                {item.title}
              </div>
              <p className="text-muted mt-0.5 text-[12px] leading-relaxed">{item.body}</p>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ payday */

function usualPayDate(month: string, payday: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const day = Math.min(payday, new Date(y, m, 0).getDate());
  return `${month}-${String(day).padStart(2, "0")}`;
}

function dayBefore(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const prev = new Date(y, m - 1, d - 1, 12);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-${String(prev.getDate()).padStart(2, "0")}`;
}

/** "26 Nov – 26 Dec · This month" plus a salary-date chip to move this month's payday. */
function PaydayControl({ data, index }: { data: BudgetPayload; index: number }) {
  const info = data.months[index]!;
  const next = data.months[index + 1];
  const wrap = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pay = useBudgetMutation(budgetApi.setPayday);
  const usual = usualPayDate(info.month, data.payday);
  const status = info.is_current ? "This month" : info.is_past ? "What happened" : "Plan";
  const range = next
    ? `${formatIsoDate(info.starts_on)} – ${formatIsoDate(dayBefore(next.starts_on))}`
    : `from ${formatIsoDate(info.starts_on)}`;

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="focus-ring text-muted-2 hover:text-accent rounded-md px-1 text-[10.5px] transition-colors"
        title="Your month starts when the salary arrives. Click to change."
      >
        {data.payday === 1 && !info.pay_overridden ? status : `${range} · ${status}`}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={wrap} align="center">
        <div className="text-foreground mb-2 flex items-center gap-2 text-[12px] font-semibold">
          <Banknote className="text-accent size-3.5" />
          {monthLabel(info.month, "long")} salary arrives
        </div>
        <DayCalendar
          value={info.starts_on}
          highlight={usual}
          initialMonth={info.month}
          onChange={(iso) => pay.mutate({ month: info.month, date: iso === usual ? null : iso })}
        />
        <div className="border-border mt-3 space-y-2 border-t pt-3">
          <label className="text-foreground-soft flex items-center justify-between gap-3 text-[12px]">
            Usually on the
            <Select
              value={data.payday}
              onChange={(e) => pay.mutate({ day: Number(e.target.value) })}
              className="h-8 w-[76px] rounded-lg px-2.5 text-[12px]"
            >
              {Array.from({ length: 31 }).map((_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}.
                </option>
              ))}
            </Select>
          </label>
          {info.pay_overridden ? (
            <button
              type="button"
              onClick={() => pay.mutate({ month: info.month, date: null })}
              className="focus-ring text-accent text-[11.5px] font-medium hover:underline"
            >
              Reset to the usual {formatIsoDate(usual)}
            </button>
          ) : null}
          <p className="text-muted-2 max-w-[236px] text-[11px] leading-relaxed">
            The month starts at 00:00 on this day. Until then it stays a plan.
          </p>
          {pay.isError ? (
            <p className="text-danger text-[11px]">{errorMessage(pay.error)}</p>
          ) : null}
        </div>
      </Popover>
    </div>
  );
}

/* ------------------------------------------------------------------ month view */

const PEEK_KEY = "budget.peeked-months";

function readPeeked(): string[] {
  try {
    const raw = window.localStorage.getItem(PEEK_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

function rememberPeek(month: string) {
  try {
    const list = readPeeked().filter((m) => m !== month);
    window.localStorage.setItem(PEEK_KEY, JSON.stringify([...list, month].slice(-24)));
  } catch {
    /* private mode: the plan still shows for this visit */
  }
}

/** Keep what the user typed: digits, one decimal separator, spaces dropped. */
function cleanAmount(raw: string) {
  return raw.replace(/\s/g, "").replace(",", ".");
}

function sameAmount(a: string, b: string) {
  return parseNumber(cleanAmount(a)) === parseNumber(b);
}

function AmountField({
  id,
  value,
  onChange,
  onEnter,
  label,
  large,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  label: string;
  large?: boolean;
}) {
  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="decimal"
        enterKeyHint="next"
        autoComplete="off"
        aria-label={label}
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        onFocus={(e) => e.currentTarget.select()}
        className={cn(
          "pr-9 text-right tabular-nums",
          large ? "h-11 text-[17px] font-semibold" : "h-10 w-[128px] sm:w-[136px]",
        )}
      />
      <span className="text-muted-2 pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[11px]">
        kr
      </span>
    </div>
  );
}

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
  // Saving can also start the month today when the salary came early.
  const saveMonth = useBudgetMutation(
    async ({
      startOn,
      ...payload
    }: Parameters<typeof budgetApi.setMonth>[0] & { startOn: string | null }) => {
      let out: BudgetPayload | null = null;
      if (startOn) out = await budgetApi.setPayday({ month: payload.month, date: startOn });
      if (payload.cells.length || !out) out = await budgetApi.setMonth(payload);
      return out;
    },
  );
  const [startToday, setStartToday] = useState(true);
  const goalById = useMemo(() => new Map(data.goals.map((g) => [g.id, g])), [data.goals]);
  const [peeked, setPeeked] = useState<string[]>([]);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [scope, setScope] = useState<"month" | "onward">("month");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const focusOnOpen = useRef<string | null>(null);

  useEffect(() => setPeeked(readPeeked()), []);

  const idx = data.months.findIndex((m) => m.month === month);
  const info = data.months[idx];

  const groups = TYPE_ORDER.map((type) => ({
    type,
    rows: data.categories.filter(
      (c) =>
        c.type === type &&
        (parseNumber(c.values[month]) > 0 ||
          ((!c.end || c.end >= month) && (!c.start || c.start <= month))),
    ),
  })).filter((g) => g.rows.length > 0);
  const rows = groups.flatMap((g) => g.rows);

  const original = (id: string) =>
    id === "income"
      ? (info?.income ?? "0")
      : (data.categories.find((c) => c.id === id)?.values[month] ?? "0");
  const changed = draft
    ? Object.entries(draft).filter(([id, v]) => !sameAmount(v, original(id)))
    : [];
  const dirty = changed.length > 0;
  const invalid = draft
    ? Object.values(draft).some((v) => {
        const t = cleanAmount(v);
        return t !== "" && (!/^\d*\.?\d*$/.test(t) || t === ".");
      })
    : false;

  // Warn before leaving the page with unsaved amounts.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (!draft) return;
    const target = focusOnOpen.current;
    focusOnOpen.current = null;
    if (target) document.getElementById(`amt-${target}`)?.focus();
    else
      document
        .getElementById("budget-month")
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [draft]);

  useEffect(() => {
    if (!savedAt) return;
    const t = window.setTimeout(() => setSavedAt(null), 2600);
    return () => window.clearTimeout(t);
  }, [savedAt]);

  if (!info) return null;
  const upcoming = !info.is_past && !info.is_current;
  const currentIdx = data.months.findIndex((m) => m.month === data.current_month);
  // Only the month right after the current one can start early.
  const canStartToday = upcoming && currentIdx >= 0 && idx === currentIdx + 1;
  const startNow = canStartToday && startToday;
  const editing = draft !== null;
  const hideUntilPayday = upcoming && !editing && !peeked.includes(month);

  const startEditing = (focusId?: string) => {
    const next: Record<string, string> = { income: String(parseNumber(info.income) || "") };
    for (const c of rows) next[c.id] = String(parseNumber(c.values[month]) || "");
    focusOnOpen.current = focusId ?? null;
    setScope("month");
    setStartToday(true);
    saveMonth.reset();
    setDraft(next);
  };
  const stopEditing = () => {
    if (dirty && !window.confirm("Discard the amounts you changed?")) return false;
    setDraft(null);
    saveMonth.reset();
    return true;
  };
  const go = (to: number) => {
    const target = data.months[to];
    if (!target || (editing && !stopEditing())) return;
    setMonth(target.month);
  };
  const peek = () => {
    rememberPeek(month);
    setPeeked((p) => [...p, month]);
  };
  const submit = () => {
    if (invalid) return;
    if (!dirty && !startNow) {
      // Nothing changed: keep the plan as it is and show it, not the payday screen.
      if (upcoming) peek();
      setDraft(null);
      setSavedAt(month);
      return;
    }
    saveMonth.mutate(
      {
        month,
        scope,
        startOn: startNow ? data.today : null,
        cells: changed.map(([category_id, amount]) => ({
          category_id,
          amount: cleanAmount(amount) || "0",
        })),
      },
      {
        onSuccess: () => {
          if (upcoming && !startNow) peek();
          setDraft(null);
          setSavedAt(month);
        },
      },
    );
  };
  const nextField = (id: string) => {
    const order = ["income", ...rows.map((c) => c.id)];
    const nextId = order[order.indexOf(id) + 1];
    const el = nextId ? document.getElementById(`amt-${nextId}`) : null;
    if (el) el.focus();
    else submit();
  };
  const fieldProps = (id: string, label: string) => ({
    id: `amt-${id}`,
    label,
    value: draft?.[id] ?? "",
    onChange: (v: string) => setDraft((d) => (d ? { ...d, [id]: v } : d)),
    onEnter: () => nextField(id),
  });

  // While editing, the totals follow what's typed.
  const draftTotal = (id: string) => parseNumber(cleanAmount(draft?.[id] ?? "")) || 0;
  const income = editing ? draftTotal("income") : parseNumber(info.income);
  const allocated = editing
    ? rows.reduce((s, c) => s + draftTotal(c.id), 0) +
      // categories not shown this month still count in the server's total
      Math.max(
        0,
        parseNumber(info.allocated) - rows.reduce((s, c) => s + parseNumber(c.values[month]), 0),
      )
    : parseNumber(info.allocated);
  const leftover = income - allocated;

  return (
    <Card id="budget-month" className="scroll-mt-20 overflow-visible p-0">
      <div className="border-border flex flex-col gap-3 border-b px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <div className="flex items-center justify-between gap-1 sm:justify-start">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => go(idx - 1)}
            disabled={idx <= 0}
            aria-label="Previous month"
          >
            <ChevronLeft />
          </Button>
          <div className="min-w-0 flex-1 text-center sm:min-w-[170px] sm:flex-none">
            <div className="text-foreground text-[16px] font-semibold tracking-[-0.02em]">
              {monthLabel(month, "long")}
            </div>
            <PaydayControl data={data} index={idx} />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => go(idx + 1)}
            disabled={idx >= data.months.length - 1}
            aria-label="Next month"
          >
            <ChevronRight />
          </Button>
        </div>
        {editing ? null : (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <AnimatePresence>
              {savedAt === month ? (
                <motion.span
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="text-healthy col-span-2 inline-flex items-center justify-center gap-1 text-[12px] font-medium sm:col-span-1"
                >
                  <Check className="size-3.5" /> Saved
                </motion.span>
              ) : null}
            </AnimatePresence>
            <Button size="sm" variant="secondary" className="h-9" onClick={() => startEditing()}>
              <Pencil /> Edit month
            </Button>
            <Button size="sm" variant="soft" className="h-9" onClick={() => onEditCategory(null)}>
              <Plus /> Category
            </Button>
          </div>
        )}
      </div>

      {hideUntilPayday ? (
        <UpcomingMonth data={data} info={info} onPeek={peek} onFill={() => startEditing()} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && editing) stopEditing();
          }}
        >
          <div className="bg-border grid grid-cols-3 gap-px">
            <div className={cn("bg-card px-3 py-3.5 sm:px-6 sm:py-4", editing && "col-span-3")}>
              <label htmlFor="amt-income" className="text-muted block text-[11px]">
                Income{editing ? ` · ${monthLabel(month, "long")}` : ""}
              </label>
              {editing ? (
                <div className="mt-1.5 sm:max-w-[260px]">
                  <AmountField {...fieldProps("income", "Income")} large />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => startEditing("income")}
                  className={cn(
                    "focus-ring hover:text-accent mt-1 -ml-1 rounded-lg px-1 text-left text-[16px] font-semibold tracking-[-0.03em] tabular-nums transition-colors sm:text-[20px]",
                    info.income_overridden &&
                      "decoration-muted-2 underline decoration-dotted underline-offset-4",
                  )}
                  title="Tap to change"
                >
                  <Money value={info.income} decimals={0} />
                </button>
              )}
            </div>
            <div className="bg-card px-3 py-3.5 sm:px-6 sm:py-4">
              <div className="text-muted text-[11px]">Planned</div>
              <div className="text-foreground mt-1 text-[16px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[20px]">
                <Money value={allocated} decimals={0} />
              </div>
            </div>
            <div
              className={cn(
                "px-3 py-3.5 sm:px-6 sm:py-4",
                leftover < 0 ? "bg-danger-soft" : "bg-card",
                editing && "col-span-2",
              )}
            >
              <div className="text-muted text-[11px]">Leftover</div>
              <div
                className={cn(
                  "mt-1 text-[16px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[20px]",
                  leftover < 0 ? "text-danger" : "text-healthy",
                )}
              >
                <Money value={leftover} decimals={0} />
              </div>
            </div>
          </div>

          {upcoming && !editing ? (
            <div className="bg-surface text-muted mx-4 mt-4 flex items-start gap-2 rounded-xl px-3 py-2 text-[12px] leading-relaxed sm:mx-6">
              <Banknote className="text-muted-2 mt-0.5 size-3.5 shrink-0" />
              <span>
                This is the plan. Nothing here counts toward your pots or wealth until the salary
                arrives on {formatIsoDate(info.starts_on, true)}.
              </span>
            </div>
          ) : null}
          {editing ? (
            <div className="bg-accent-soft/60 text-foreground-soft mx-4 mt-4 rounded-xl px-3 py-2 text-[12px] leading-relaxed sm:mx-6">
              Type this month&apos;s amounts, then press <strong>Save</strong>. Nothing is saved
              until you do.
            </div>
          ) : null}
          {!editing && income > 0 ? (
            <div className="px-4 pt-4 sm:px-6">
              <div className="bg-border/60 flex h-2.5 overflow-hidden rounded-full">
                {TYPE_ORDER.map((type) => {
                  const v = parseNumber(info.by_type[type]);
                  if (v <= 0) return null;
                  return (
                    <div
                      key={type}
                      className="h-full transition-[width] duration-500"
                      style={{
                        width: `${(v / Math.max(income, allocated)) * 100}%`,
                        background: typeMeta[type].color,
                      }}
                      title={`${typeMeta[type].label}: ${formatNOK(v, { decimals: 0 })}`}
                    />
                  );
                })}
              </div>
              <div className="text-muted mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px]">
                {TYPE_ORDER.filter((t) => parseNumber(info.by_type[t]) > 0).map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5">
                    <span className={cn("size-2 rounded-full", typeMeta[t].dot)} />
                    {typeMeta[t].label}{" "}
                    {formatPercent(parseNumber(info.by_type[t]) / income, { decimals: 0 })}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="divide-border divide-y px-1.5 pt-3 pb-2 sm:px-3">
            {groups.map((group) => {
              const subtotal = group.rows.reduce(
                (s, c) => s + (editing ? draftTotal(c.id) : parseNumber(c.values[month])),
                0,
              );
              return (
                <section key={group.type} className="py-2">
                  <div className="flex items-center justify-between px-2.5 py-1.5 sm:px-3">
                    <span className="text-muted flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] uppercase">
                      <span className={cn("size-2 rounded-full", typeMeta[group.type].dot)} />
                      {typeMeta[group.type].label}
                    </span>
                    <span className="text-foreground-soft text-[12px] font-medium tabular-nums">
                      <Money value={subtotal} decimals={0} />
                    </span>
                  </div>
                  <ul>
                    {group.rows.map((c) => {
                      const goal = c.goal_id ? goalById.get(c.goal_id) : undefined;
                      const value = parseNumber(c.values[month]);
                      const note =
                        c.debt?.paid_off_after && c.debt.paid_off_after >= month && value > 0
                          ? c.debt.paid_off_after === month
                            ? "last payment"
                            : `until ${monthLabel(c.debt.paid_off_after, "long")}`
                          : null;
                      const tags =
                        c.invest || goal || (!c.goal_id && c.goal?.target) || note ? (
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {c.invest ? (
                              <span className="bg-accent-soft text-accent rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.08em] uppercase">
                                Ideas
                              </span>
                            ) : null}
                            {goal ? (
                              <span className="bg-chart-1/10 text-foreground-soft inline-flex max-w-full items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium">
                                <Target className="size-2.5 shrink-0" />
                                <span className="truncate">{goal.name}</span>{" "}
                                {formatPercent(goal.progress, { decimals: 0 })}
                              </span>
                            ) : null}
                            {!c.goal_id && c.goal?.target ? (
                              <span className="text-muted-2 text-[10.5px]">
                                {formatPercent(c.goal.progress ?? 0, { decimals: 0 })} of goal
                              </span>
                            ) : null}
                            {note ? (
                              <span className="text-muted-2 text-[10.5px]">{note}</span>
                            ) : null}
                          </span>
                        ) : null;
                      return (
                        <li
                          key={c.id}
                          className={cn(
                            "group flex min-h-12 items-center gap-3 rounded-xl px-2.5 py-1.5 transition-colors sm:px-3",
                            !editing && "hover:bg-surface",
                          )}
                        >
                          {editing ? (
                            <label htmlFor={`amt-${c.id}`} className="flex min-w-0 flex-1 flex-col">
                              <span className="text-foreground truncate text-[13.5px]">
                                {c.name}
                              </span>
                              {tags}
                            </label>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onEditCategory(c)}
                              className="focus-ring flex min-w-0 flex-1 flex-col items-start rounded text-left"
                            >
                              <span className="flex max-w-full items-center gap-1.5">
                                <span className="text-foreground truncate text-[13.5px]">
                                  {c.name}
                                </span>
                                <Pencil className="text-muted-2 size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                              </span>
                              {tags}
                            </button>
                          )}
                          {editing ? (
                            <AmountField {...fieldProps(c.id, c.name)} />
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEditing(c.id)}
                              className={cn(
                                "focus-ring hover:bg-accent-soft hover:text-accent -mr-1 min-h-9 shrink-0 rounded-lg px-2 text-[13.5px] tabular-nums transition-colors",
                                value === 0 ? "text-muted-2" : "text-foreground",
                                c.overridden.includes(month) &&
                                  "decoration-muted-2 underline decoration-dotted underline-offset-4",
                              )}
                              title={
                                c.overridden.includes(month)
                                  ? "Changed for this month only"
                                  : "Tap to change"
                              }
                            >
                              {value === 0 ? "–" : <Money value={value} decimals={0} />}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>

          {editing ? (
            <div className="border-border bg-card/95 sticky bottom-[calc(4.25rem+max(env(safe-area-inset-bottom),0.5rem))] z-20 rounded-b-[inherit] border-t px-4 py-3 backdrop-blur-md sm:px-6 lg:bottom-0">
              {saveMonth.isError ? (
                <p className="text-danger mb-2 text-[12px]">{errorMessage(saveMonth.error)}</p>
              ) : invalid ? (
                <p className="text-danger mb-2 text-[12px]">
                  Use numbers only, like 12500 or 99.90.
                </p>
              ) : null}
              {canStartToday ? (
                <div className="bg-accent-soft/60 mb-3 flex items-center gap-3 rounded-xl px-3 py-2.5">
                  <Switch
                    checked={startToday}
                    onCheckedChange={setStartToday}
                    label={`Salary is in: start ${monthLabel(month, "long")} today`}
                  />
                  <button
                    type="button"
                    onClick={() => setStartToday((v) => !v)}
                    className="text-foreground-soft min-w-0 text-left text-[12.5px] leading-snug"
                  >
                    <span className="text-foreground font-semibold">Salary is in</span>, start{" "}
                    {monthLabel(month, "long")} today so it counts now
                    {startToday ? null : (
                      <span className="text-muted-2 block text-[11px]">
                        Off: it stays a plan until {formatIsoDate(info.starts_on, true)}
                      </span>
                    )}
                  </button>
                </div>
              ) : null}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Segmented
                  size="sm"
                  className="w-full sm:w-auto [&>button]:flex-1"
                  options={[
                    { value: "month", label: `Only ${monthLabel(month, "long")}` },
                    { value: "onward", label: "This and later months" },
                  ]}
                  value={scope}
                  onChange={setScope}
                />
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-11 sm:h-9.5"
                    onClick={stopEditing}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="h-11 sm:h-9.5"
                    disabled={saveMonth.isPending || invalid}
                  >
                    {saveMonth.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                    {startNow
                      ? dirty
                        ? "Save & start"
                        : "Start today"
                      : dirty
                        ? `Save ${changed.length === 1 ? "1 change" : `${changed.length} changes`}`
                        : "Save"}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </form>
      )}
    </Card>
  );
}

/** How the coming salary will be split, as one bar. */
function SplitPreview({ info }: { info: BudgetPayload["months"][number] }) {
  const income = parseNumber(info.income);
  const allocated = parseNumber(info.allocated);
  const base = Math.max(income, allocated);
  if (base <= 0) return null;
  const leftover = Math.max(0, income - allocated);
  return (
    <div className="w-full max-w-sm">
      <div className="bg-border/60 flex h-2 overflow-hidden rounded-full">
        {TYPE_ORDER.map((type) => {
          const v = parseNumber(info.by_type[type]);
          return v > 0 ? (
            <div
              key={type}
              className="h-full"
              style={{
                width: `${(v / base) * 100}%`,
                background: typeMeta[type].color,
                opacity: 0.55,
              }}
            />
          ) : null;
        })}
      </div>
      <div className="text-muted-2 mt-1.5 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10.5px]">
        {TYPE_ORDER.filter((t) => parseNumber(info.by_type[t]) > 0).map((t) => (
          <span key={t} className="inline-flex items-center gap-1">
            <span className={cn("size-1.5 rounded-full", typeMeta[t].dot)} />
            {typeMeta[t].label} {formatNOK(info.by_type[t], { decimals: 0 })}
          </span>
        ))}
        {leftover > 0 ? <span>· {formatNOK(leftover, { decimals: 0 })} left over</span> : null}
      </div>
    </div>
  );
}

/** A month whose salary hasn't arrived yet: empty until 00:00 on payday. */
function UpcomingMonth({
  data,
  info,
  onPeek,
  onFill,
}: {
  data: BudgetPayload;
  info: BudgetPayload["months"][number];
  onPeek: () => void;
  onFill: () => void;
}) {
  const count = data.categories.filter((c) => parseNumber(c.values[info.month]) > 0).length;
  const [y, m, d] = info.starts_on.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = data.today.split("-").map(Number) as [number, number, number];
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
  const pay = useBudgetMutation(budgetApi.setPayday);
  const currentIdx = data.months.findIndex((x) => x.month === data.current_month);
  // Salary came early: only the month right after this one can start today.
  const isNext = data.months[currentIdx + 1]?.month === info.month;
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-10 text-center sm:px-6 sm:py-14">
      <span className="bg-accent-soft text-accent flex size-11 items-center justify-center rounded-2xl">
        <Banknote className="size-5" />
      </span>
      <div>
        <div className="text-foreground text-[16px] font-semibold tracking-[-0.02em]">
          Starts {formatIsoDate(info.starts_on, true)} at 00:00
        </div>
        <div className="text-muted-2 mt-0.5 text-[12px]">
          {days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : "today"}
        </div>
      </div>
      <SplitPreview info={info} />
      <p className="text-muted max-w-sm text-[12.5px] leading-relaxed">
        When your salary arrives,{" "}
        <Money value={info.income} decimals={0} className="text-foreground font-medium" /> is split
        into your {count} categories automatically. Until then nothing here counts.
      </p>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        {isNext && days > 0 ? (
          <Button
            className="h-11 sm:h-9.5"
            disabled={pay.isPending}
            onClick={() => pay.mutate({ month: info.month, date: data.today })}
          >
            {pay.isPending ? <Loader2 className="animate-spin" /> : <Banknote />}
            Salary arrived today
          </Button>
        ) : null}
        <Button
          variant={isNext && days > 0 ? "secondary" : "primary"}
          className="h-11 sm:h-9.5"
          onClick={onFill}
        >
          <Pencil /> Fill in this month
        </Button>
        <Button variant="ghost" className="h-11 sm:h-9.5" onClick={onPeek}>
          See the plan
        </Button>
      </div>
      {pay.isError ? (
        <p className="text-danger text-[12px]">{errorMessage(pay.error)}</p>
      ) : isNext && days > 0 ? (
        <p className="text-muted-2 max-w-sm text-[11px] leading-relaxed">
          Got paid early? &ldquo;Salary arrived today&rdquo; starts {monthLabel(info.month, "long")}{" "}
          now, so it counts toward your pots and wealth.
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ year grid */

export function YearGrid({ data }: { data: BudgetPayload }) {
  const cell = useBudgetMutation(budgetApi.setCell);
  const years = useMemo(
    () => Array.from(new Set(data.months.map((m) => m.month.slice(0, 4)))),
    [data.months],
  );
  const [year, setYear] = useState(data.current_month.slice(0, 4));
  const months = data.months.filter((m) => m.month.startsWith(year));
  const rows = TYPE_ORDER.flatMap((type) => data.categories.filter((c) => c.type === type)).filter(
    (c) => months.some((m) => parseNumber(c.values[m.month]) > 0),
  );

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-border flex items-center justify-between gap-3 border-b px-5 py-3.5 sm:px-6">
        <h2 className="text-foreground text-[15px] font-semibold tracking-[-0.02em]">Year plan</h2>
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
            <tr className="text-muted-2 text-[10.5px] tracking-[0.06em] uppercase">
              <th className="bg-card sticky left-0 z-10 px-4 py-2 text-left font-medium">
                Category
              </th>
              {months.map((m) => (
                <th
                  key={m.month}
                  className={cn(
                    "px-1.5 py-2 text-right font-medium",
                    m.is_current && "bg-accent-soft text-accent",
                  )}
                >
                  {monthLabel(m.month).split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-border/70 border-t">
                <td className="bg-card sticky left-0 z-10 max-w-[170px] truncate px-4 py-1">
                  <span className="inline-flex items-center gap-2">
                    <span className={cn("size-1.5 shrink-0 rounded-full", typeMeta[c.type].dot)} />
                    <span className="text-foreground-soft truncate">{c.name}</span>
                  </span>
                </td>
                {months.map((m) => (
                  <td
                    key={m.month}
                    className={cn(
                      "px-0.5 py-0.5 text-right",
                      m.is_current && "bg-accent-soft/50",
                      m.is_past && "opacity-70",
                    )}
                  >
                    <EditableAmount
                      value={c.values[m.month] ?? "0"}
                      month={m.month}
                      label={c.name}
                      overridden={c.overridden.includes(m.month)}
                      onSave={(amount, scope) =>
                        cell.mutate({ category_id: c.id, month: m.month, amount, scope })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-border border-t-2 font-medium">
              <td className="bg-card text-foreground sticky left-0 z-10 px-4 py-2">Planned</td>
              {months.map((m) => (
                <td
                  key={m.month}
                  className={cn(
                    "px-2 py-2 text-right tabular-nums",
                    m.is_current && "bg-accent-soft/50",
                  )}
                >
                  <Money value={m.allocated} decimals={0} />
                </td>
              ))}
            </tr>
            <tr className="border-border/70 border-t">
              <td className="bg-card text-foreground sticky left-0 z-10 px-4 py-1">Income</td>
              {months.map((m) => (
                <td
                  key={m.month}
                  className={cn("px-0.5 py-0.5 text-right", m.is_current && "bg-accent-soft/50")}
                >
                  <EditableAmount
                    value={m.income}
                    month={m.month}
                    label="Income"
                    overridden={m.income_overridden}
                    onSave={(amount, scope) =>
                      cell.mutate({ category_id: "income", month: m.month, amount, scope })
                    }
                  />
                </td>
              ))}
            </tr>
            <tr className="border-border/70 border-t font-semibold">
              <td className="bg-card text-foreground sticky left-0 z-10 px-4 py-2">Leftover</td>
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
      <p className="border-border text-muted-2 border-t px-5 py-2.5 text-[11px] sm:px-6">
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
    setValues(
      Object.fromEntries(pots.map((p) => [p.id, String(parseNumber(p.goal?.saved) || "")])),
    );
    setOther(String(parseNumber(data.checkpoint?.other) || ""));
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const expected =
    pots.reduce((sum, p) => sum + parseNumber(p.goal?.saved), 0) +
    parseNumber(data.checkpoint?.other);
  const actual = pots.reduce((sum, p) => sum + parseNumber(values[p.id]), 0) + parseNumber(other);
  const diff = actual - expected;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6">
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
          What do you really have?
        </DialogTitle>
        <p className="text-muted mt-1 text-[12.5px] leading-relaxed">
          Check your bank and type what&apos;s in each pot today. Past months stay as they were;
          from now on everything counts from these amounts.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              { balances: values, other: other || "0" },
              { onSuccess: () => onOpenChange(false) },
            );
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
          <div className="bg-surface mt-2 space-y-1 rounded-2xl px-4 py-3 text-[12.5px]">
            <div className="text-muted flex justify-between">
              <span>The plan says</span>
              <span className="tabular-nums">{formatNOK(expected, { decimals: 0 })}</span>
            </div>
            <div className="text-foreground flex justify-between font-semibold">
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
          {save.isError ? (
            <p className="text-danger text-[12px]">{errorMessage(save.error)}</p>
          ) : null}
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

export function SavingsCard({
  data,
  onAddCategory,
  onEditCategory,
}: {
  data: BudgetPayload;
  onAddCategory: (preset: Partial<CategoryInput>) => void;
  onEditCategory: (c: BudgetCategory) => void;
}) {
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [goalDialog, setGoalDialog] = useState<{ open: boolean; goal: BudgetGoal | null }>({
    open: false,
    goal: null,
  });
  const [deleting, setDeleting] = useState<BudgetGoal | null>(null);
  const general = data.categories.filter((c) => c.type === "savings" && !c.invest && !c.goal_id);
  const stocks = data.categories.filter((c) => c.type === "savings" && c.invest);
  const pots = data.categories.filter((c) => c.type === "savings" && !c.invest);
  const other = parseNumber(data.checkpoint?.other);
  const total =
    general.reduce((sum, c) => sum + parseNumber(c.goal?.saved), 0) +
    data.goals.reduce((sum, g) => sum + parseNumber(g.saved), 0) +
    other;
  const checked = data.checkpoint
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(
        new Date(data.checkpoint.date),
      )
    : null;
  const monthly = (list: BudgetCategory[]) =>
    list.reduce((sum, c) => sum + parseNumber(c.values[data.current_month]), 0);

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <PiggyBank className="text-accent size-4" />
            <h2 className="text-foreground text-[15px] font-semibold tracking-[-0.02em]">
              Savings
            </h2>
          </div>
          <div className="text-muted mt-1 text-[12px]">
            <span className="text-foreground text-[18px] font-semibold tracking-[-0.02em] tabular-nums">
              <Money value={total} decimals={0} />
            </span>{" "}
            saved ·{" "}
            {checked
              ? `checked ${checked}, plus what you've saved since`
              : "estimated from the plan, not checked yet"}
          </div>
        </div>
        <div className="flex gap-1.5">
          {pots.length ? (
            <Button size="sm" variant="ghost" onClick={() => setBalanceOpen(true)}>
              <Check /> Update balances
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="soft"
            onClick={() => setGoalDialog({ open: true, goal: null })}
          >
            <Plus /> New goal
          </Button>
        </div>
      </div>

      {/* Goals */}
      <SavingsSection
        icon={<Target className="size-3.5" />}
        title="Goals"
        hint="Saving for something specific"
      >
        {data.goals.length === 0 ? (
          <p className="text-muted text-[12.5px] leading-relaxed">
            Add what you&apos;re saving for, e.g.{" "}
            <span className="text-foreground-soft">Bike: 30 000 kr by June 2027</span>. You&apos;ll
            see how much to put aside each month.
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {data.goals.map((g) => (
              <GoalItem
                key={g.id}
                goal={g}
                categories={data.categories}
                currentMonth={data.current_month}
                onEdit={() => setGoalDialog({ open: true, goal: g })}
                onDelete={() => setDeleting(g)}
                onAddCategory={onAddCategory}
                onEditCategory={onEditCategory}
              />
            ))}
          </ul>
        )}
      </SavingsSection>

      {/* General savings */}
      <SavingsSection
        icon={<PiggyBank className="size-3.5" />}
        title="General savings"
        hint={
          general.length
            ? `+${formatNOK(monthly(general), { decimals: 0 })} this month`
            : "A buffer, not for anything specific"
        }
        onAdd={() => onAddCategory({ type: "savings", goal_id: null, invest: false })}
      >
        {general.length === 0 && other <= 0 ? (
          <p className="text-muted-2 text-[12px]">No general savings yet.</p>
        ) : (
          <ul className="divide-border divide-y">
            {general.map((c) => (
              <SavingsRow
                key={c.id}
                name={c.name}
                saved={c.goal?.saved ?? "0"}
                monthly={c.values[data.current_month] ?? "0"}
                onClick={() => onEditCategory(c)}
              />
            ))}
            {other > 0 ? (
              <SavingsRow name="Other savings (not in a pot)" saved={String(other)} />
            ) : null}
          </ul>
        )}
      </SavingsSection>

      {/* Stocks */}
      <SavingsSection
        icon={<TrendingUp className="size-3.5" />}
        title="Stocks"
        hint={
          stocks.length
            ? `+${formatNOK(monthly(stocks), { decimals: 0 })} this month`
            : "Invested on Nordnet"
        }
        onAdd={() => onAddCategory({ type: "savings", invest: true, goal_id: null })}
      >
        {stocks.length === 0 ? (
          <p className="text-muted-2 text-[12px]">No monthly investing planned.</p>
        ) : (
          <ul className="divide-border divide-y">
            {stocks.map((c) => (
              <SavingsRow
                key={c.id}
                name={c.name}
                monthly={c.values[data.current_month] ?? "0"}
                onClick={() => onEditCategory(c)}
              />
            ))}
          </ul>
        )}
      </SavingsSection>

      <BalanceDialog open={balanceOpen} onOpenChange={setBalanceOpen} data={data} />
      <GoalDialog
        open={goalDialog.open}
        goal={goalDialog.goal}
        minMonth={data.current_month}
        onOpenChange={(open) => setGoalDialog((d) => ({ ...d, open }))}
        onDelete={setDeleting}
      />
      <DeleteGoalDialog goal={deleting} onOpenChange={(open) => !open && setDeleting(null)} />
    </Card>
  );
}

function SavingsSection({
  icon,
  title,
  hint,
  onAdd,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  onAdd?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-border mt-5 border-t pt-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
          <span className="text-muted flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.1em] whitespace-nowrap uppercase">
            {icon}
            {title}
          </span>
          <span className="text-muted-2 text-[11px] sm:truncate">{hint}</span>
        </div>
        {onAdd ? (
          <button
            type="button"
            onClick={onAdd}
            className="focus-ring text-accent hover:bg-accent-soft inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium"
          >
            <Plus className="size-3" /> Add
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function SavingsRow({
  name,
  saved,
  monthly,
  onClick,
}: {
  name: string;
  saved?: string;
  monthly?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="text-foreground min-w-0 flex-1 truncate text-[13px]">{name}</span>
      {monthly !== undefined ? (
        <span className="text-muted-2 text-[11.5px] tabular-nums">
          {parseNumber(monthly) > 0 ? `+${formatNOK(monthly, { decimals: 0 })}/mo` : "paused"}
        </span>
      ) : null}
      {saved !== undefined ? (
        <span className="text-foreground w-24 text-right text-[13px] font-medium tabular-nums">
          <Money value={saved} decimals={0} />
        </span>
      ) : null}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="focus-ring hover:bg-surface -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left"
        >
          {content}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-2">{content}</div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ category dialog */

export function CategoryDialog({
  open,
  category,
  preset,
  goals,
  currentMonth,
  onOpenChange,
}: {
  open: boolean;
  category: BudgetCategory | null;
  preset?: Partial<CategoryInput> | null;
  goals: BudgetGoal[];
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
            goal_id: category.goal_id,
            target: category.target ? String(parseNumber(category.target)) : "",
            target_date: category.target_date,
            start_balance: String(parseNumber(category.start_balance) || ""),
            debt_balance: category.debt_balance ? String(parseNumber(category.debt_balance)) : "",
          }
        : { name: "", type: "fixed", amount: "", start: currentMonth, end: null, ...preset },
    );
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, category, preset, currentMonth]);

  const set = <K extends keyof CategoryInput>(key: K, value: CategoryInput[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const saveGoal = useBudgetMutation(budgetApi.saveGoal);
  const [newGoal, setNewGoal] = useState<{
    name: string;
    target: string;
    target_date: string | null;
  }>({ name: "", target: "", target_date: null });
  const [creatingGoal, setCreatingGoal] = useState(false);
  // While the user hasn't typed an amount, goal suggestions fill it in.
  const [amountTouched, setAmountTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAmountTouched(!!category || !!preset?.amount);
    setCreatingGoal(false);
    setNewGoal({ name: "", target: "", target_date: null });
    saveGoal.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const dest: Destination =
    form.type !== "savings"
      ? "general"
      : creatingGoal
        ? "new"
        : form.invest
          ? "stocks"
          : form.goal_id && goals.some((g) => g.id === form.goal_id)
            ? form.goal_id
            : "general";
  const pickDest = (d: Destination) => {
    setCreatingGoal(d === "new");
    if (d === "new" && !newGoal.name) setNewGoal((g) => ({ ...g, name: form.name }));
    setForm((prev) => ({
      ...prev,
      invest: d === "stocks",
      goal_id: d !== "general" && d !== "stocks" && d !== "new" ? d : null,
    }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let goalId: string | null = null;
    if (form.type === "savings" && dest === "new") {
      const before = new Set(goals.map((g) => g.id));
      try {
        const out = await saveGoal.mutateAsync({
          name: newGoal.name || form.name,
          target: newGoal.target,
          target_date: newGoal.target_date,
        });
        goalId = out.goals.find((g) => !before.has(g.id))?.id ?? null;
      } catch {
        return;
      }
    } else if (form.type === "savings" && dest !== "general" && dest !== "stocks") {
      goalId = dest;
    }
    const isSavings = form.type === "savings";
    save.mutate(
      {
        ...form,
        invest: isSavings && dest === "stocks",
        goal_id: goalId,
        // Targets live on goals now; a category only says where its money goes.
        target: null,
        target_date: null,
        start_balance: isSavings && dest === "general" ? form.start_balance : "0",
      },
      { onSuccess: () => onOpenChange(false) },
    );
  };
  const linkedGoal = goals.find((g) => g.id === dest);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto p-6">
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
          {category ? `Edit ${category.name}` : "New category"}
        </DialogTitle>
        <form onSubmit={submit} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="c-name">Name</Label>
            <Input
              id="c-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              required
            />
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
                    form.type === t
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-border text-muted hover:border-border-strong",
                  )}
                >
                  <span className={cn("size-2 rounded-full", typeMeta[t].dot)} />
                  {typeMeta[t].label}
                </button>
              ))}
            </div>
          </div>
          {form.type === "savings" ? (
            <div className="space-y-3">
              <div>
                <Label>Where does the money go?</Label>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5" role="radiogroup">
                  <DestinationOption
                    selected={dest === "general"}
                    onClick={() => pickDest("general")}
                    icon={<PiggyBank className="size-4" />}
                    title="General savings"
                    detail="A buffer, not for anything specific"
                  />
                  {goals.map((g) => (
                    <DestinationOption
                      key={g.id}
                      selected={dest === g.id}
                      onClick={() => pickDest(g.id)}
                      icon={<Target className="size-4" />}
                      title={g.name}
                      detail={
                        g.status === "reached"
                          ? "Already reached"
                          : `${formatNOK(g.saved, { decimals: 0 })} of ${formatNOK(g.target, { decimals: 0 })}` +
                            (g.target_date ? ` · by ${monthLabel(g.target_date, "long")}` : "")
                      }
                      progress={parseNumber(g.progress)}
                    />
                  ))}
                  <DestinationOption
                    selected={dest === "stocks"}
                    onClick={() => pickDest("stocks")}
                    icon={<TrendingUp className="size-4" />}
                    title="Stocks"
                    detail="Invested on Nordnet; used as the monthly amount on Ideas"
                  />
                  <DestinationOption
                    selected={dest === "new"}
                    onClick={() => pickDest("new")}
                    icon={<Plus className="size-4" />}
                    title="A new goal"
                    detail="Something new you're saving for"
                    dashed
                  />
                </div>
              </div>

              {dest === "general" ? (
                <div className="grid grid-cols-[1fr_140px] items-center gap-3">
                  <Label htmlFor="c-bal" className="mb-0">
                    Already in this pot
                  </Label>
                  <Input
                    id="c-bal"
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={form.start_balance ?? ""}
                    onChange={(e) => set("start_balance", e.target.value)}
                    placeholder="0"
                  />
                </div>
              ) : null}

              {linkedGoal ? (
                <GoalHint
                  goal={linkedGoal}
                  categoryId={category?.id}
                  wasLinked={category?.goal_id === linkedGoal.id}
                  amount={form.amount}
                  autoFill={!amountTouched}
                  onUse={(v) => set("amount", v)}
                />
              ) : null}

              {dest === "new" ? (
                <NewGoalFields
                  value={newGoal}
                  onChange={setNewGoal}
                  startMonth={form.start || currentMonth}
                  autoFill={!amountTouched}
                  onUse={(v) => set("amount", v)}
                />
              ) : null}
              {saveGoal.isError ? (
                <p className="text-danger text-[12px]">{errorMessage(saveGoal.error)}</p>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="c-amount">Per month</Label>
              <Input
                id="c-amount"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => {
                  setAmountTouched(true);
                  set("amount", e.target.value);
                }}
                placeholder="0"
              />
            </div>
            <div>
              <Label htmlFor="c-start">From</Label>
              <MonthPicker
                id="c-start"
                value={form.start}
                onChange={(v) => set("start", v)}
                placeholder="Now"
                clearable={false}
              />
            </div>
            <div>
              <Label htmlFor="c-end">Until</Label>
              <MonthPicker
                id="c-end"
                value={form.end}
                onChange={(v) => set("end", v)}
                placeholder="No end"
                min={form.start ?? undefined}
                align="end"
              />
            </div>
          </div>

          {form.type === "debt" ? (
            <div className="bg-surface rounded-2xl p-3.5">
              <Label htmlFor="c-debt">Still owed today (optional)</Label>
              <Input
                id="c-debt"
                inputMode="decimal"
                value={form.debt_balance ?? ""}
                onChange={(e) => set("debt_balance", e.target.value)}
                placeholder="e.g. 12 000"
              />
              <p className="text-muted-2 mt-1.5 text-[11px]">
                Payments stop automatically once it&apos;s paid off.
              </p>
            </div>
          ) : null}

          {save.isError ? (
            <p className="text-danger text-[12px]">{errorMessage(save.error)}</p>
          ) : null}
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
            <Button type="submit" disabled={save.isPending || saveGoal.isPending}>
              {save.isPending || saveGoal.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Check />
              )}{" "}
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Destination = "general" | "stocks" | "new" | (string & {});

function DestinationOption({
  selected,
  onClick,
  icon,
  title,
  detail,
  progress,
  dashed,
}: {
  selected: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  detail: string;
  progress?: number;
  dashed?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        "focus-ring flex w-full min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
        selected
          ? "border-accent bg-accent-soft"
          : cn(
              "border-border hover:border-border-strong hover:bg-surface",
              dashed && "border-dashed",
            ),
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          selected ? "bg-accent text-accent-foreground" : "bg-surface text-muted",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[13px] font-medium",
            selected ? "text-accent" : "text-foreground",
          )}
        >
          {title}
        </span>
        <span className="text-muted-2 block truncate text-[11px]">{detail}</span>
        {progress !== undefined ? (
          <span className="bg-border/70 mt-1 block h-1 overflow-hidden rounded-full">
            <span
              className="bg-chart-1 block h-full rounded-full"
              style={{ width: `${Math.max(2, Math.min(1, progress) * 100)}%` }}
            />
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-full border",
          selected ? "border-accent bg-accent" : "border-border-strong",
        )}
      >
        {selected ? <span className="bg-accent-foreground size-1.5 rounded-full" /> : null}
      </span>
    </button>
  );
}

/** Create a goal inline from the category dialog, with the monthly amount it needs. */
function NewGoalFields({
  value,
  onChange,
  startMonth,
  autoFill,
  onUse,
}: {
  value: { name: string; target: string; target_date: string | null };
  onChange: (v: { name: string; target: string; target_date: string | null }) => void;
  startMonth: string;
  autoFill?: boolean;
  onUse: (amount: string) => void;
}) {
  const target = parseNumber(value.target);
  const months =
    value.target_date && value.target_date >= startMonth
      ? (Number(value.target_date.slice(0, 4)) - Number(startMonth.slice(0, 4))) * 12 +
        (Number(value.target_date.slice(5, 7)) - Number(startMonth.slice(5, 7))) +
        1
      : 0;
  const suggested = target > 0 && months > 0 ? Math.ceil(target / months / 50) * 50 : 0;
  useEffect(() => {
    if (autoFill && suggested > 0) onUse(String(suggested));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFill, suggested]);
  return (
    <div className="border-border space-y-3 rounded-xl border p-3">
      <div>
        <Label htmlFor="ng-name">Goal name</Label>
        <Input
          id="ng-name"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          placeholder="Bike, House, Life…"
          required
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="ng-target">Target</Label>
          <Input
            id="ng-target"
            inputMode="decimal"
            value={value.target}
            onChange={(e) => onChange({ ...value, target: e.target.value })}
            placeholder="30 000"
            required
          />
        </div>
        <div>
          <Label htmlFor="ng-date">By</Label>
          <MonthPicker
            id="ng-date"
            value={value.target_date}
            onChange={(v) => onChange({ ...value, target_date: v })}
            placeholder="Any time"
            min={startMonth}
            align="end"
          />
        </div>
      </div>
      {suggested > 0 ? (
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-foreground-soft">
            Save{" "}
            <span className="text-foreground font-semibold tabular-nums">
              {formatNOK(suggested, { decimals: 0 })}
            </span>{" "}
            a month for {months} months
          </span>
          <Button type="button" size="sm" variant="soft" onClick={() => onUse(String(suggested))}>
            Use
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ goals */

function addMonths(key: string, count: number) {
  const [y, m] = key.split("-").map(Number);
  const index = (y ?? 2000) * 12 + ((m ?? 1) - 1) + count;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** What this category should put in, and when the goal is reached with the amount typed. */
function GoalHint({
  goal,
  categoryId,
  wasLinked,
  amount,
  autoFill,
  onUse,
}: {
  goal: BudgetGoal;
  categoryId?: string;
  wasLinked: boolean;
  amount: string;
  autoFill?: boolean;
  onUse: (value: string) => void;
}) {
  const own = wasLinked ? parseNumber(goal.categories.find((c) => c.id === categoryId)?.amount) : 0;
  const others = parseNumber(goal.planned_per_month) - own;
  const toSave = parseNumber(goal.to_save);
  const needed = parseNumber(goal.needed_per_month);
  const suggested = Math.max(0, Math.ceil((needed - others) / 50) * 50);
  useEffect(() => {
    if (autoFill && suggested > 0) onUse(String(suggested));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFill, suggested, goal.id]);
  const monthly = parseNumber(amount) + others;
  const months = toSave > 0 && monthly > 0 ? Math.ceil(toSave / monthly) : null;
  const eta =
    toSave <= 0
      ? goal.first_open_month
      : months
        ? addMonths(goal.first_open_month, months - 1)
        : null;
  const late = eta && goal.target_date ? eta > goal.target_date : false;

  if (goal.status === "reached") {
    return (
      <p className="bg-healthy-soft text-healthy rounded-xl px-3 py-2 text-[12px]">
        {goal.name} is already full. This category won&apos;t add more to it.
      </p>
    );
  }
  return (
    <div className="border-border bg-card space-y-2 rounded-xl border px-3 py-2.5 text-[12px]">
      <div className="text-muted flex items-baseline justify-between gap-2">
        <span>
          {goal.name}:{" "}
          <Money value={goal.remaining} decimals={0} className="text-foreground font-medium" /> to
          go
          {goal.target_date ? ` by ${monthLabel(goal.target_date, "long")}` : ""}
        </span>
      </div>
      {goal.target_date && suggested > 0 ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-foreground-soft">
            Suggested:{" "}
            <span className="text-foreground font-semibold tabular-nums">
              {formatNOK(suggested, { decimals: 0 })}
            </span>{" "}
            / month
            {others > 0 ? (
              <span className="text-muted-2 block text-[11px]">
                other categories already add {formatNOK(others, { decimals: 0 })}
              </span>
            ) : null}
          </span>
          <Button type="button" size="sm" variant="soft" onClick={() => onUse(String(suggested))}>
            Use
          </Button>
        </div>
      ) : null}
      {goal.target_date && suggested === 0 && others > 0 ? (
        <p className="text-healthy">Other categories already get it there on time.</p>
      ) : null}
      {parseNumber(amount) > 0 ? (
        <p className={cn("text-[11.5px]", late ? "text-watch" : "text-healthy")}>
          {eta
            ? `With this you get there around ${monthLabel(eta, "long")}${late ? " (after your date)" : ""}. It stops by itself once full.`
            : "Not reached with this amount."}
        </p>
      ) : null}
    </div>
  );
}

export function GoalDialog({
  open,
  goal,
  minMonth,
  onOpenChange,
  onDelete,
}: {
  open: boolean;
  goal: BudgetGoal | null;
  minMonth: string;
  onOpenChange: (open: boolean) => void;
  onDelete?: (goal: BudgetGoal) => void;
}) {
  const save = useBudgetMutation(budgetApi.saveGoal);
  const [form, setForm] = useState<GoalInput>({ name: "", target: "" });

  useEffect(() => {
    if (!open) return;
    setForm(
      goal
        ? {
            id: goal.id,
            name: goal.name,
            target: String(parseNumber(goal.target)),
            target_date: goal.target_date,
            start_balance: String(parseNumber(goal.start_balance) || ""),
          }
        : { name: "", target: "", target_date: null, start_balance: "" },
    );
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal]);

  const set = <K extends keyof GoalInput>(key: K, value: GoalInput[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6">
        <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
          {goal ? `Edit ${goal.name}` : "New savings goal"}
        </DialogTitle>
        <p className="text-muted mt-1 text-[12.5px]">
          Something you&apos;re saving for: a house, a bike, a buffer. Link savings categories to it
          to fill it.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(form, { onSuccess: () => onOpenChange(false) });
          }}
          className="mt-4 space-y-4"
        >
          <div>
            <Label htmlFor="g-name">Name</Label>
            <Input
              id="g-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="Bike, House, Life…"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="g-target">Target</Label>
              <Input
                id="g-target"
                inputMode="decimal"
                value={form.target}
                onChange={(e) => set("target", e.target.value)}
                placeholder="30 000"
                required
              />
            </div>
            <div>
              <Label htmlFor="g-date">By</Label>
              <MonthPicker
                id="g-date"
                value={form.target_date}
                onChange={(v) => set("target_date", v)}
                placeholder="Any time"
                min={minMonth}
              />
            </div>
            <div>
              <Label htmlFor="g-bal">Already saved</Label>
              <Input
                id="g-bal"
                inputMode="decimal"
                value={form.start_balance ?? ""}
                onChange={(e) => set("start_balance", e.target.value)}
                placeholder="0"
              />
            </div>
          </div>
          {save.isError ? (
            <p className="text-danger text-[12px]">{errorMessage(save.error)}</p>
          ) : null}
          <div className="flex items-center justify-between gap-2 pt-1">
            {goal ? (
              <Button
                type="button"
                variant="ghost"
                className="text-danger"
                onClick={() => {
                  onOpenChange(false);
                  onDelete?.(goal);
                }}
              >
                <Trash2 /> Delete goal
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

const goalStatusMeta: Record<BudgetGoal["status"], { label: string; cls: string }> = {
  reached: { label: "Reached", cls: "bg-healthy-soft text-healthy" },
  on_track: { label: "On track", cls: "bg-healthy-soft text-healthy" },
  behind: { label: "Behind", cls: "bg-watch-soft text-watch" },
  not_started: { label: "Not planned yet", cls: "bg-surface text-muted" },
  missed: { label: "Date passed", cls: "bg-danger-soft text-danger" },
};

/** "Dec 2026": short enough for a phone line, still clear about the year. */
function monthYear(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(
    new Date(y ?? 2000, (m ?? 1) - 1, 1, 12),
  );
}

function describeLink(link: BudgetGoal["categories"][number], currentMonth: string) {
  const monthly = parseNumber(link.amount);
  if (link.start && link.end && link.start === link.end) {
    return `${formatNOK(link.in_so_far || link.amount, { decimals: 0 })} in ${monthYear(link.start)}`;
  }
  if (monthly > 0) {
    const from = link.start && link.start > currentMonth ? monthYear(link.start) : null;
    const until = link.end ? monthYear(link.end) : null;
    const when =
      from && until
        ? ` · ${from} – ${until}`
        : from
          ? ` · from ${from}`
          : until
            ? ` · until ${until}`
            : "";
    return `+${formatNOK(monthly, { decimals: 0 })}/mo${when}`;
  }
  return parseNumber(link.in_so_far) > 0
    ? `${formatNOK(link.in_so_far, { decimals: 0 })} put in, finished`
    : "paused";
}

function GoalItem({
  goal: g,
  categories,
  currentMonth,
  onEdit,
  onDelete,
  onAddCategory,
  onEditCategory,
}: {
  goal: BudgetGoal;
  categories: BudgetCategory[];
  currentMonth: string;
  onEdit: () => void;
  onDelete: () => void;
  onAddCategory: (preset: Partial<CategoryInput>) => void;
  onEditCategory: (c: BudgetCategory) => void;
}) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const pct = Math.min(1, parseNumber(g.progress));
  const status = goalStatusMeta[g.status];
  const short = parseNumber(g.shortfall_per_month);
  const needed = parseNumber(g.needed_per_month);
  const presetAmount = g.status === "not_started" ? needed : short;
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);

  return (
    <li className="border-border bg-card relative flex flex-col rounded-2xl border p-4 transition-shadow hover:shadow-[0_1px_12px_rgba(0,0,0,0.04)]">
      <div className="flex items-start gap-3">
        <span className="bg-chart-1/10 text-chart-1 flex size-9 shrink-0 items-center justify-center rounded-xl">
          <Target className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-foreground truncate text-[14.5px] font-semibold tracking-[-0.01em]">
              {g.name}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                status.cls,
              )}
            >
              {status.label}
            </span>
          </div>
          <div className="text-muted mt-0.5 text-[12px] tabular-nums">
            <span className="text-foreground font-medium">
              <Money value={g.saved} decimals={0} />
            </span>{" "}
            of <Money value={g.target} decimals={0} />
            {g.target_date ? ` · by ${monthLabel(g.target_date, "long")}` : ""}
          </div>
        </div>
        <div ref={menuRef} className="relative -mt-1 -mr-1.5">
          <button
            type="button"
            aria-label={`${g.name} options`}
            onClick={() => setMenu((v) => !v)}
            className="focus-ring text-muted-2 hover:bg-surface hover:text-foreground rounded-full p-1.5"
          >
            <MoreHorizontal className="size-4" />
          </button>
          <Popover
            open={menu}
            onClose={() => setMenu(false)}
            anchor={menuRef}
            align="end"
            className="w-44 p-1.5"
          >
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                onEdit();
              }}
              className="focus-ring hover:bg-surface text-foreground flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px]"
            >
              <Pencil className="size-3.5" /> Edit goal
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                onDelete();
              }}
              className="focus-ring hover:bg-danger-soft text-danger flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px]"
            >
              <Trash2 className="size-3.5" /> Delete goal
            </button>
          </Popover>
        </div>
      </div>

      <div className="mt-3.5 flex items-center gap-2.5">
        <div className="bg-border/70 h-2 flex-1 overflow-hidden rounded-full">
          <motion.div
            className="bg-chart-1 h-full rounded-full"
            initial={{ width: 0 }}
            animate={{ width: `${Math.max(2, pct * 100)}%` }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
        <span className="text-foreground-soft w-9 text-right text-[11.5px] font-medium tabular-nums">
          {formatPercent(pct, { decimals: 0 })}
        </span>
      </div>

      {g.target_date && g.status !== "reached" && g.status !== "missed" ? (
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10.5px]">
          <div className="bg-surface rounded-xl px-2.5 py-1.5">
            <div className="text-muted-2">Needed</div>
            <div className="text-foreground text-[12.5px] font-semibold tabular-nums">
              {formatNOK(needed, { decimals: 0 })}
              <span className="text-muted-2 font-normal">/mo</span>
            </div>
          </div>
          <div className="bg-surface rounded-xl px-2.5 py-1.5">
            <div className="text-muted-2">Planned</div>
            <div
              className={cn(
                "text-[12.5px] font-semibold tabular-nums",
                short > 0 ? "text-watch" : "text-healthy",
              )}
            >
              {formatNOK(g.planned_per_month, { decimals: 0 })}
              <span className="text-muted-2 font-normal">/mo</span>
            </div>
          </div>
          <div className="bg-surface rounded-xl px-2.5 py-1.5">
            <div className="text-muted-2">Time left</div>
            <div className="text-foreground text-[12.5px] font-semibold tabular-nums">
              {g.months_left} mo
            </div>
          </div>
        </div>
      ) : null}

      <p className="text-foreground-soft mt-3 text-[12px] leading-relaxed">{g.suggestion}</p>

      {g.categories.length ? (
        <div className="mt-3">
          <div className="text-muted-2 mb-1 text-[10px] font-semibold tracking-[0.1em] uppercase">
            Money going in
          </div>
          <ul className="divide-border/70 divide-y">
            {g.categories.map((link) => {
              const c = byId.get(link.id);
              return (
                <li key={link.id}>
                  <button
                    type="button"
                    onClick={() => c && onEditCategory(c)}
                    className="focus-ring hover:bg-surface group -mx-1.5 flex w-[calc(100%+0.75rem)] items-start gap-2 rounded-lg px-1.5 py-2 text-left"
                  >
                    <span className="bg-chart-1 mt-1.5 size-1.5 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                      <span className="text-foreground block truncate text-[12.5px]">
                        {link.name || "Monthly saving"}
                      </span>
                      <span className="text-muted mt-0.5 block text-[11.5px] leading-snug tabular-nums sm:mt-0 sm:ml-auto sm:text-right">
                        {describeLink(link, currentMonth)}
                      </span>
                    </span>
                    <Pencil className="text-muted-2 mt-0.5 size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {g.status !== "reached" ? (
        <div className="mt-auto flex flex-wrap gap-1.5 pt-3.5">
          <div ref={addRef} className="relative">
            <Button type="button" size="sm" variant="soft" onClick={() => setAdding((v) => !v)}>
              <Plus /> Add money
            </Button>
            <Popover
              open={adding}
              onClose={() => setAdding(false)}
              anchor={addRef}
              className="w-[260px]"
            >
              <AddMoneyForm goal={g} currentMonth={currentMonth} onDone={() => setAdding(false)} />
            </Popover>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              onAddCategory({
                name: g.categories.length ? `${g.name} monthly` : g.name,
                type: "savings",
                goal_id: g.id,
                amount: presetAmount > 0 ? String(Math.ceil(presetAmount / 50) * 50) : "",
                start: g.first_open_month,
              })
            }
          >
            <Repeat /> {g.categories.length ? "Monthly saving" : "Save monthly"}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** One-off amount towards a goal, e.g. "I put 2 000 in for the bike this month". */
function AddMoneyForm({
  goal,
  currentMonth,
  onDone,
}: {
  goal: BudgetGoal;
  currentMonth: string;
  onDone: () => void;
}) {
  const add = useBudgetMutation((args: { amount: string; month: string }) =>
    budgetApi.addToGoal(goal.id, args),
  );
  const [amount, setAmount] = useState("");
  const [month, setMonth] = useState<string | null>(currentMonth);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const value = parseNumber(amount);
  const after = parseNumber(goal.saved) + value;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value > 0) add.mutate({ amount, month: month ?? currentMonth }, { onSuccess: onDone });
      }}
      className="space-y-2.5"
    >
      <div className="text-foreground text-[12.5px] font-semibold">Add money to {goal.name}</div>
      <div className="grid grid-cols-[1fr_112px] gap-2">
        <Input
          ref={ref}
          inputMode="decimal"
          placeholder="2 000"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="h-9 text-right tabular-nums"
        />
        <MonthPicker value={month} onChange={setMonth} clearable={false} align="end" />
      </div>
      {value > 0 ? (
        <p className="text-muted text-[11.5px]">
          {goal.name} goes to{" "}
          <span className="text-foreground font-medium tabular-nums">
            {formatNOK(after, { decimals: 0 })}
          </span>{" "}
          (
          {formatPercent(Math.min(1, after / Math.max(1, parseNumber(goal.target))), {
            decimals: 0,
          })}
          )
        </p>
      ) : (
        <p className="text-muted-2 text-[11px]">A one-off amount on top of the monthly plan.</p>
      )}
      {add.isError ? <p className="text-danger text-[11.5px]">{errorMessage(add.error)}</p> : null}
      <Button type="submit" size="sm" className="w-full" disabled={value <= 0 || add.isPending}>
        {add.isPending ? <Loader2 className="animate-spin" /> : <Check />} Add
      </Button>
    </form>
  );
}

function DeleteGoalDialog({
  goal,
  onOpenChange,
}: {
  goal: BudgetGoal | null;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useBudgetMutation((args: { id: string; withCategories: boolean }) =>
    budgetApi.deleteGoal(args.id, args.withCategories),
  );
  const [withCategories, setWithCategories] = useState(false);
  useEffect(() => {
    if (goal) {
      setWithCategories(false);
      remove.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goal]);
  const count = goal?.categories.length ?? 0;
  return (
    <Dialog open={!!goal} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-6">
        <span className="bg-danger-soft text-danger flex size-10 items-center justify-center rounded-2xl">
          <Trash2 className="size-4" />
        </span>
        <DialogTitle className="mt-3 text-[17px] font-semibold tracking-[-0.02em]">
          Delete {goal?.name}?
        </DialogTitle>
        <p className="text-muted mt-1 text-[12.5px] leading-relaxed">
          {count
            ? `${formatNOK(goal?.saved ?? 0, { decimals: 0 })} is saved towards it through ${count} ${count === 1 ? "category" : "categories"}. What should happen to ${count === 1 ? "it" : "them"}?`
            : "Nothing is linked to it, so nothing else changes."}
        </p>
        {count ? (
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-1.5" role="radiogroup">
            <DestinationOption
              selected={!withCategories}
              onClick={() => setWithCategories(false)}
              icon={<PiggyBank className="size-4" />}
              title="Keep as general savings"
              detail="The money and monthly saving stay"
            />
            <DestinationOption
              selected={withCategories}
              onClick={() => setWithCategories(true)}
              icon={<Trash2 className="size-4" />}
              title="Delete the categories too"
              detail="Removes them from your budget"
            />
          </div>
        ) : null}
        {remove.isError ? (
          <p className="text-danger mt-3 text-[12px]">{errorMessage(remove.error)}</p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={remove.isPending}
            onClick={() =>
              goal &&
              remove.mutate(
                { id: goal.id, withCategories },
                { onSuccess: () => onOpenChange(false) },
              )
            }
          >
            {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete goal
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
