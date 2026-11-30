"use client";

import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { usePrivacy } from "@/providers/privacy-provider";
import { cn } from "@/lib/utils";
import {
  formatCurrency,
  formatNOK,
  formatPercent,
  parseNumber,
} from "@/lib/utils";

export function useHiddenAmounts() {
  return usePrivacy().hidden;
}

export function HiddenAmount({ className }: { className?: string }) {
  return (
    <span className={cn("select-none tracking-[0.16em]", className)} aria-label="Amount hidden">
      ••••
    </span>
  );
}

export function Money({
  value,
  currency = "NOK",
  decimals = 2,
  signed = false,
  compact = false,
  animate: shouldAnimate = false,
  className,
  hideZero = false,
}: {
  value: string | number | null | undefined;
  currency?: string;
  decimals?: number;
  signed?: boolean;
  compact?: boolean;
  animate?: boolean;
  className?: string;
  hideZero?: boolean;
}) {
  const { hidden } = usePrivacy();
  const reducedMotion = useReducedMotion();
  const target = parseNumber(value);
  const [display, setDisplay] = useState(shouldAnimate && !reducedMotion ? 0 : target);
  const hasAnimated = useRef(false);

  useEffect(() => {
    if (!shouldAnimate || reducedMotion || hasAnimated.current) {
      setDisplay(target);
      return;
    }
    hasAnimated.current = true;
    const controls = animate(0, target, {
      duration: 1.05,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [target, shouldAnimate, reducedMotion]);

  if (hidden) return <HiddenAmount className={className} />;
  if (hideZero && target === 0) return <span className={className}>—</span>;

  const formatted =
    currency === "NOK"
      ? formatNOK(display, { decimals, signed, compact })
      : formatCurrency(display, currency, decimals);

  return (
    <span className={cn("numeric", className)} title={formatted}>
      {formatted}
    </span>
  );
}

export function Percent({
  value,
  decimals = 1,
  signed = false,
  className,
}: {
  value: string | number | null | undefined;
  decimals?: number;
  signed?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("numeric", className)} title={formatPercent(value, { decimals, signed })}>
      {formatPercent(value, { decimals, signed })}
    </span>
  );
}
