"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
const toMonthKey = (y: number, m: number) => `${y}-${pad(m)}`;
const toIsoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function formatMonthKey(key: string | null | undefined) {
  if (!key) return "";
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${y}`;
}

export function formatIsoDate(iso: string | null | undefined, withYear = false) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}${withYear ? ` ${y}` : ""}`;
}

/** Small popover anchored under its trigger; closes on outside click or Escape. */
export function Popover({
  open,
  onClose,
  align = "start",
  className,
  children,
  anchor,
}: {
  open: boolean;
  onClose: () => void;
  align?: "start" | "end" | "center";
  className?: string;
  children: React.ReactNode;
  anchor: React.RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (anchor.current && !anchor.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, onClose, anchor]);
  return (
    <AnimatePresence>
      {open ? (
        <div
          className={cn(
            "absolute top-full z-[60] mt-1.5",
            align === "center" ? "left-1/2 -translate-x-1/2" : align === "end" ? "right-0" : "left-0",
          )}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className={cn("rounded-2xl border border-border bg-card p-3 text-left shadow-float", className)}
          >
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

/** Month picker: a button that opens a year + 12-month grid. Value is "YYYY-MM". */
export function MonthPicker({
  id,
  value,
  onChange,
  placeholder = "Pick a month",
  min,
  clearable = true,
  align,
}: {
  id?: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  placeholder?: string;
  min?: string;
  clearable?: boolean;
  align?: "start" | "end";
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const now = new Date();
  const [year, setYear] = useState(() => Number((value || min || "").slice(0, 4)) || now.getFullYear());
  useEffect(() => {
    if (open) setYear(Number((value || min || "").slice(0, 4)) || now.getFullYear());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const todayKey = toMonthKey(now.getFullYear(), now.getMonth() + 1);

  return (
    <div ref={wrap} className="relative">
      <button
        id={id}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "focus-ring flex h-10 w-full items-center gap-2 rounded-xl border border-border bg-card px-3 text-left text-[13px] transition-colors hover:border-border-strong",
          open && "border-accent",
          value ? "text-foreground" : "text-muted-2",
        )}
      >
        <CalendarDays className="size-3.5 shrink-0 text-muted-2" />
        <span className="flex-1 truncate">{value ? formatMonthKey(value) : placeholder}</span>
        {value && clearable ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
            className="-mr-1 rounded-full p-0.5 text-muted-2 hover:bg-surface hover:text-foreground"
          >
            <X className="size-3" />
          </span>
        ) : null}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={wrap} align={align} className="w-[232px]">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setYear((y) => y - 1)}
            disabled={!!min && year <= Number(min.slice(0, 4))}
            className="focus-ring rounded-full p-1 text-muted hover:bg-surface disabled:opacity-30"
            aria-label="Previous year"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-[13px] font-semibold tabular-nums text-foreground">{year}</span>
          <button
            type="button"
            onClick={() => setYear((y) => y + 1)}
            className="focus-ring rounded-full p-1 text-muted hover:bg-surface"
            aria-label="Next year"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((label, i) => {
            const key = toMonthKey(year, i + 1);
            const selected = key === value;
            const disabled = !!min && key < min;
            return (
              <button
                key={label}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(key);
                  setOpen(false);
                }}
                className={cn(
                  "focus-ring rounded-lg py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-30",
                  selected
                    ? "bg-accent text-accent-foreground"
                    : key === todayKey
                      ? "text-accent ring-1 ring-accent/40 hover:bg-accent-soft"
                      : "text-foreground-soft hover:bg-surface",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}

/** Calendar grid for picking one day. Value is "YYYY-MM-DD". */
export function DayCalendar({
  value,
  onChange,
  initialMonth,
  highlight,
}: {
  value: string | null;
  onChange: (iso: string) => void;
  initialMonth?: string;
  highlight?: string;
}) {
  const start = (value || initialMonth || new Date().toISOString()).slice(0, 7);
  const [cursor, setCursor] = useState(start);
  const [y, m] = cursor.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(y, m, 0).getDate();
  const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday = 0
  const shift = (n: number) => {
    const index = y * 12 + (m - 1) + n;
    setCursor(toMonthKey(Math.floor(index / 12), (index % 12) + 1));
  };
  const today = new Date();
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth() + 1, today.getDate());

  return (
    <div className="w-[236px]">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} className="focus-ring rounded-full p-1 text-muted hover:bg-surface" aria-label="Previous month">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[13px] font-semibold text-foreground">{formatMonthKey(cursor)}</span>
        <button type="button" onClick={() => shift(1)} className="focus-ring rounded-full p-1 text-muted hover:bg-surface" aria-label="Next month">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((d) => (
          <span key={d} className="py-1 text-[10px] font-medium uppercase text-muted-2">
            {d}
          </span>
        ))}
        {Array.from({ length: firstWeekday }).map((_, i) => (
          <span key={`e${i}`} />
        ))}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const iso = toIsoDate(y, m, i + 1);
          const selected = iso === value;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onChange(iso)}
              className={cn(
                "focus-ring aspect-square rounded-lg text-[12px] tabular-nums transition-colors",
                selected
                  ? "bg-accent font-semibold text-accent-foreground"
                  : iso === highlight
                    ? "font-medium text-accent ring-1 ring-accent/40 hover:bg-accent-soft"
                    : iso === todayIso
                      ? "font-semibold text-foreground underline underline-offset-2 hover:bg-surface"
                      : "text-foreground-soft hover:bg-surface",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
