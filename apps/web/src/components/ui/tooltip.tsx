"use client";

import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import * as React from "react";

import { cn } from "@/lib/utils";

export function Tooltip({
  children,
  content,
  side = "top",
  align = "center",
  className,
}: {
  children: React.ReactNode;
  content: React.ReactNode;
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>["side"];
  align?: React.ComponentProps<typeof TooltipPrimitive.Content>["align"];
  className?: string;
}) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={8}
          className={cn(
            "z-50 max-w-[280px] rounded-xl border border-border bg-card px-3 py-2 text-[12px] leading-relaxed text-foreground-soft shadow-float",
            "data-[state=delayed-open]:animate-[fadeUp_140ms_ease-out] data-[state=closed]:opacity-0",
            className,
          )}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-[var(--card)]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
