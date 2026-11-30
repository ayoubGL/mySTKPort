"use client";

import { cn } from "@/lib/utils";

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  label,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "focus-ring relative inline-flex h-6 w-10.5 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        checked ? "border-accent bg-accent" : "border-border-strong bg-surface",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none absolute size-4.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(.16,1,.3,1)]",
          checked ? "translate-x-[1.35rem]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}
