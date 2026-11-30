import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none tracking-[0.01em] whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      variant: {
        neutral: "border-border bg-surface text-muted",
        accent: "border-accent/15 bg-accent-soft text-accent",
        healthy: "border-healthy/15 bg-healthy-soft text-healthy",
        watch: "border-watch/15 bg-watch-soft text-watch",
        danger: "border-danger/15 bg-danger-soft text-danger",
        info: "border-info/15 bg-info-soft text-info",
        gold: "border-gold/20 bg-gold-soft text-gold",
        outline: "border-border bg-transparent text-foreground-soft",
        dark: "border-white/10 bg-white/8 text-white/80",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
