"use client";

import { Command } from "cmdk";
import {
  ArrowRight,
  Coins,
  Eye,
  FileUp,
  History,
  LayoutDashboard,
  MessageCircle,
  Moon,
  PieChart,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Telescope,
  TrendingUp,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePrivacy } from "@/providers/privacy-provider";

const navigation = [
  { href: "/", label: "Overview", icon: LayoutDashboard, hint: "Dashboard" },
  { href: "/plan", label: "This month", icon: Sparkles, hint: "Monthly plan" },
  { href: "/portfolio", label: "Portfolio", icon: PieChart, hint: "Holdings" },
  { href: "/dividends", label: "Dividends", icon: Coins, hint: "Income calendar" },
  { href: "/discover", label: "Discover", icon: Telescope, hint: "Watchlist" },
  { href: "/projections", label: "Projections", icon: TrendingUp, hint: "Scenarios" },
  { href: "/history", label: "History", icon: History, hint: "Journal & outcomes" },
  { href: "/assistant", label: "Assistant", icon: MessageCircle, hint: "Ask questions" },
  { href: "/import", label: "Import", icon: FileUp, hint: "CSV, XLSX, PDF or manual" },
  { href: "/settings", label: "Settings", icon: Settings2, hint: "Rules & providers" },
];

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { setTheme, resolvedTheme } = useTheme();
  const { hidden, setHidden } = usePrivacy();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent layout="custom" className="top-[18%] max-w-xl translate-y-0 overflow-hidden p-0 sm:top-[22%]" showClose={false}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command
          loop
          className="flex max-h-[min(70vh,560px)] flex-col rounded-3xl bg-card"
          label="Command menu"
        >
          <div className="flex items-center gap-2.5 border-b border-border px-4">
            <Search className="size-4 shrink-0 text-muted" />
            <Command.Input
              autoFocus
              placeholder="Jump to a page, ask the assistant, import…"
              className="h-14 w-full border-0 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-2"
            />
            <kbd className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted">
              esc
            </kbd>
          </div>
          <Command.List className="hide-scrollbar overflow-y-auto p-2">
            <Command.Empty className="px-3 py-10 text-center text-[13px] text-muted">
              Nothing matched that search.
            </Command.Empty>
            <Command.Group
              heading="Go to"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.13em] [&_[cmdk-group-heading]]:text-muted-2"
            >
              {navigation.map((item) => (
                <Command.Item
                  key={item.href}
                  value={`${item.label} ${item.hint}`}
                  onSelect={() => go(item.href)}
                  className="group flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px] text-foreground-soft aria-selected:bg-accent-soft aria-selected:text-accent"
                >
                  <span className="flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-muted group-aria-selected:border-accent/15 group-aria-selected:bg-card group-aria-selected:text-accent [&_svg]:size-3.5">
                    <item.icon />
                  </span>
                  <span className="flex-1 font-medium">{item.label}</span>
                  <span className="text-[11px] text-muted-2">{item.hint}</span>
                  <ArrowRight className="size-3 opacity-0 transition-opacity group-aria-selected:opacity-60" />
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group
              heading="Actions"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-4 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.13em] [&_[cmdk-group-heading]]:text-muted-2"
            >
              <Command.Item
                value="ask assistant chat"
                onSelect={() => go("/assistant")}
                className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px] text-foreground-soft aria-selected:bg-accent-soft aria-selected:text-accent"
              >
                <span className="flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-muted [&_svg]:size-3.5">
                  <Sparkles />
                </span>
                Ask the assistant
              </Command.Item>
              <Command.Item
                value="toggle privacy hide amounts screenshot"
                onSelect={() => {
                  setHidden(!hidden);
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px] text-foreground-soft aria-selected:bg-accent-soft aria-selected:text-accent"
              >
                <span className="flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-muted [&_svg]:size-3.5">
                  <Eye />
                </span>
                <span className="flex-1">{hidden ? "Show amounts" : "Hide amounts for screenshots"}</span>
                <span className="text-[11px] text-muted-2">{hidden ? "Hidden" : "Visible"}</span>
              </Command.Item>
              <Command.Item
                value="toggle theme dark light"
                onSelect={() => {
                  if (!mounted) return;
                  setTheme(resolvedTheme === "dark" ? "light" : "dark");
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px] text-foreground-soft aria-selected:bg-accent-soft aria-selected:text-accent"
              >
                <span className="flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-muted [&_svg]:size-3.5">
                  {mounted && resolvedTheme === "dark" ? <Sun /> : <Moon />}
                </span>
                {mounted && resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              </Command.Item>
            </Command.Group>
          </Command.List>
          <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[10.5px] text-muted-2">
            <span>
              <kbd className="rounded border border-border bg-surface px-1 py-0.5">↑</kbd>{" "}
              <kbd className="rounded border border-border bg-surface px-1 py-0.5">↓</kbd> navigate
            </span>
            <span>
              <kbd className="rounded border border-border bg-surface px-1 py-0.5">↵</kbd> open
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
