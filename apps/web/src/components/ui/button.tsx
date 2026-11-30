import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "focus-ring pressable inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-[13px] font-medium tracking-[-0.01em] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-accent text-accent-foreground shadow-[0_1px_1px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-accent-hover",
        secondary:
          "border border-border bg-card text-foreground shadow-[0_1px_1px_rgba(23,33,27,0.02)] hover:border-border-strong hover:bg-surface",
        soft: "bg-accent-soft text-accent hover:bg-accent-soft/75",
        ghost: "text-foreground-soft hover:bg-foreground/5 hover:text-foreground",
        cream:
          "bg-[#f7f3e7] text-[#133e30] shadow-[0_1px_1px_rgba(0,0,0,0.08)] hover:bg-white",
        danger:
          "border border-danger/20 bg-danger-soft text-danger hover:border-danger/35 hover:bg-danger-soft/75",
        link: "h-auto rounded-none p-0 text-accent underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 px-3.5 text-[12px]",
        md: "h-9.5 px-4",
        lg: "h-11 px-5 text-[14px]",
        icon: "size-9 p-0",
        iconSm: "size-8 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
