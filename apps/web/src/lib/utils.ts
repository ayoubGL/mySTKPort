import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function parseNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const nokFormatter = new Intl.NumberFormat("nb-NO", {
  style: "currency",
  currency: "NOK",
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

const nokWholeFormatter = new Intl.NumberFormat("nb-NO", {
  style: "currency",
  currency: "NOK",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

export function formatNOK(
  value: string | number | null | undefined,
  options?: { decimals?: number; signed?: boolean; compact?: boolean },
): string {
  const amount = parseNumber(value);
  const decimals = options?.decimals;
  let formatted: string;
  if (options?.compact) {
    formatted = new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency: "NOK",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amount);
  } else if (decimals === 0) {
    formatted = nokWholeFormatter.format(amount);
  } else if (decimals !== undefined) {
    formatted = new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency: "NOK",
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(amount);
  } else {
    formatted = nokFormatter.format(amount);
  }
  if (options?.signed && amount > 0) {
    formatted = `+${formatted}`;
  }
  return formatted;
}

export function formatCurrency(
  value: string | number | null | undefined,
  currency: string,
  decimals = 2,
): string {
  const amount = parseNumber(value);
  try {
    return new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency,
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(amount);
  } catch {
    return `${formatNumber(amount, decimals)} ${currency}`;
  }
}

export function formatNumber(value: string | number | null | undefined, decimals = 2): string {
  return new Intl.NumberFormat("nb-NO", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: 0,
  }).format(parseNumber(value));
}

export function formatPercent(
  value: string | number | null | undefined,
  options?: { decimals?: number; signed?: boolean },
): string {
  const amount = parseNumber(value);
  return new Intl.NumberFormat("nb-NO", {
    style: "percent",
    maximumFractionDigits: options?.decimals ?? 1,
    minimumFractionDigits: options?.decimals ?? 1,
    signDisplay: options?.signed ? "always" : "auto",
  }).format(amount);
}

export function formatShares(value: string | number | null | undefined): string {
  const amount = parseNumber(value);
  return new Intl.NumberFormat("nb-NO", {
    maximumFractionDigits: amount < 1 ? 6 : 2,
  }).format(amount);
}

export function parseDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T12:00:00`);
  }
  return new Date(value);
}

export function formatDate(
  value: string | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions,
): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...options,
  }).format(parseDate(value));
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parseDate(value));
}

export function formatMonthLabel(value: string): string {
  const [year, month] = value.split("-");
  if (!year || !month) return value;
  const date = new Date(Number(year), Number(month) - 1, 1, 12);
  return new Intl.DateTimeFormat("nb-NO", { month: "short" }).format(date);
}

export function formatLongDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
}

export function relativeDays(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const target = parseDate(value);
  const now = new Date();
  const days = Math.round((now.getTime() - target.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function initials(value: string): string {
  return value
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function healthTone(status: string): "healthy" | "watch" | "danger" | "unknown" {
  switch (status) {
    case "HEALTHY":
      return "healthy";
    case "WATCH":
      return "watch";
    case "RED_FLAG":
      return "danger";
    default:
      return "unknown";
  }
}

export function healthLabel(status: string): string {
  switch (status) {
    case "HEALTHY":
      return "Healthy";
    case "WATCH":
      return "Watch";
    case "RED_FLAG":
      return "Red flag";
    default:
      return "No data";
  }
}

export function actionLabel(action: string): string {
  switch (action) {
    case "ADD":
      return "Add to holding";
    case "OPEN":
      return "Open position";
    case "SPLIT":
      return "Split";
    case "HOLD_CASH":
      return "Hold cash";
    case "BUY_CORE":
      return "Core purchase";
    default:
      return titleCase(action);
  }
}

export function isMarketHours(): boolean {
  const now = new Date();
  const hour = now.getHours();
  return now.getDay() >= 1 && now.getDay() <= 5 && hour >= 9 && hour < 17;
}
