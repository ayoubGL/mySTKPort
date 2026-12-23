"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  showClose = true,
  layout = "auto",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showClose?: boolean;
  /** "auto": a bottom sheet on phones, centred card from `sm` up. "custom": position it yourself. */
  layout?: "auto" | "custom";
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#07110c]/45 backdrop-blur-[3px] data-[state=closed]:opacity-0 data-[state=open]:animate-[fadeUp_160ms_ease-out]" />
      <DialogPrimitive.Content
        className={cn(
          layout === "auto"
            ? "border-border bg-card shadow-float fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl border border-b-0 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] outline-none data-[state=open]:animate-[sheetUp_220ms_cubic-bezier(0.32,0.72,0,1)] sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border-b sm:p-6 sm:data-[state=open]:animate-[fadeUp_180ms_ease-out]"
            : "border-border bg-card shadow-float fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border p-6 outline-none data-[state=open]:animate-[fadeUp_180ms_ease-out]",
          "max-w-lg",
          className,
        )}
        {...props}
      >
        {layout === "auto" ? (
          <div
            aria-hidden
            className="bg-border-strong absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full sm:hidden"
          />
        ) : null}
        {children}
        {showClose ? (
          <DialogPrimitive.Close className="focus-ring text-muted hover:bg-foreground/5 hover:text-foreground absolute top-4 right-4 rounded-full p-2 transition-colors">
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("text-foreground text-lg font-semibold tracking-[-0.02em]", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-muted mt-1.5 text-[13px] leading-relaxed", className)}
      {...props}
    />
  );
}

export const DialogPortal = DialogPrimitive.Portal;
