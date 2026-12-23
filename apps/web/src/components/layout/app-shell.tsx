"use client";

import {
  Eye,
  EyeOff,
  FlaskConical,
  LayoutDashboard,
  Menu,
  Moon,
  PieChart,
  Search,
  Settings2,
  Sun,
  Telescope,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "motion/react";

import { BrandLockup, CompassMark } from "@/components/common/brand";
import { CommandPalette } from "@/components/layout/command-palette";
import { DataFreshness } from "@/components/layout/data-freshness";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { useMeta } from "@/hooks/use-app-data";
import { cn } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

const primaryNav = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/ideas", label: "Ideas", icon: Telescope },
  { href: "/money", label: "Money", icon: Wallet },
];

const utilityNav = [
  { href: "/portfolio", label: "Holdings", icon: PieChart },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

const pageTitles: Record<string, string> = {
  "/": "Home",
  "/ideas": "Ideas",
  "/money": "Money",
  "/portfolio": "Holdings",
  "/import": "Import",
  "/settings": "Settings",
};

const mobileNav = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/ideas", label: "Ideas", icon: Telescope },
  { href: "/money", label: "Money", icon: Wallet },
];

function NavLink({
  href,
  label,
  icon: Icon,
  badge,
  onNavigate,
  mobile = false,
}: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
  onNavigate?: () => void;
  mobile?: boolean;
}) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group focus-ring relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors",
        active
          ? "bg-white/[0.085] text-sidebar-foreground"
          : "text-sidebar-muted hover:bg-white/[0.045] hover:text-sidebar-foreground",
        mobile && "py-3 text-[14px]",
      )}
    >
      {active ? (
        <motion.span
          layoutId={`sidebar-active-${mobile ? "mobile" : "desktop"}`}
          className="absolute inset-0 rounded-xl border border-white/[0.06] bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          transition={{ type: "spring", stiffness: 400, damping: 36 }}
        />
      ) : null}
      <span
        className={cn(
          "relative z-10 flex size-7 items-center justify-center rounded-lg transition-colors",
          active ? "text-[#a8e6c9]" : "text-sidebar-muted/85 group-hover:text-sidebar-fg",
        )}
      >
        <Icon className="size-[16px]" strokeWidth={1.9} />
      </span>
      <span className="relative z-10 flex-1">{label}</span>
      {badge ? (
        <span className="relative z-10 rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.12em] text-[#9ed3bb]">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const meta = useMeta();

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="px-5 pb-2 pt-5">
        <Link href="/" onClick={onNavigate} className="focus-ring inline-block rounded-xl">
          <BrandLockup />
        </Link>
      </div>

      <div className="px-3 pt-4">
        <div className="mb-2 flex items-center justify-between px-3">
          <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted/65">
            Your workspace
          </span>
          {meta.data?.demo_mode ? (
            <span className="inline-flex items-center gap-1 text-[8.5px] font-medium uppercase tracking-[0.1em] text-[#d7bf8d]/90">
              <FlaskConical className="size-2.5" /> Demo
            </span>
          ) : null}
        </div>
        <nav className="space-y-0.5" aria-label="Primary">
          {primaryNav.map((item) => (
            <NavLink key={item.href} {...item} onNavigate={onNavigate} />
          ))}
        </nav>
      </div>

      <div className="mt-auto px-3 pb-4 pt-6">
        <div className="mb-2 px-3 text-[9px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted/65">
          More
        </div>
        <nav className="space-y-0.5" aria-label="Workspace utilities">
          {utilityNav.map((item) => (
            <NavLink key={item.href} {...item} onNavigate={onNavigate} />
          ))}
        </nav>
        <div className="mt-4 flex items-start gap-2 border-t border-white/[0.07] px-2 pt-4 text-[10px] leading-relaxed text-sidebar-muted/70">
          <CompassMark size={16} className="mt-0.5 shrink-0 text-[#9ed3bb]/70" />
          <span>
            Advisory only. Local-first. Not financial advice.
          </span>
        </div>
      </div>
    </div>
  );
}

function MobileNavSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent layout="custom"
        showClose={false}
        className="left-0 top-0 h-dvh w-[88%] max-w-[330px] translate-x-0 translate-y-0 overflow-hidden rounded-none border-y-0 border-l-0 border-r-white/10 p-0"
      >
        <DialogTitle className="sr-only">Navigation</DialogTitle>
        <SidebarContent onNavigate={() => onOpenChange(false)} />
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="focus-ring absolute right-3 top-4 rounded-full p-2 text-sidebar-muted hover:bg-white/10 hover:text-sidebar-fg"
          aria-label="Close navigation"
        >
          <X className="size-4" />
        </button>
      </DialogContent>
    </Dialog>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { hidden, toggle: togglePrivacy } = usePrivacy();
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const meta = useMeta();

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeTitle = pageTitles[pathname] ?? "Home";
  const isDark = mounted && resolvedTheme === "dark";

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[258px] border-r border-white/[0.05] lg:block">
        <SidebarContent />
      </aside>

      <div className="lg:pl-[258px]">
        <header className="sticky top-0 z-30 flex h-[65px] items-center justify-between gap-3 border-b border-border/70 bg-background/80 px-4 backdrop-blur-xl sm:px-6 lg:px-9">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="focus-ring -ml-1 flex size-9 items-center justify-center rounded-xl text-foreground-soft hover:bg-foreground/5 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="size-[18px]" />
            </button>
            <Link href="/" className="flex items-center gap-2 lg:hidden" aria-label="Dividend Compass home">
              <span className="flex size-7 items-center justify-center rounded-[9px] bg-sidebar text-[#d7f1e2]">
                <CompassMark size={17} />
              </span>
            </Link>
            <div className="hidden items-center gap-2 text-[11.5px] font-medium text-muted lg:flex">
              <span className="text-muted-2">Workspace</span>
              <span className="text-border-strong">/</span>
              <span className="text-foreground-soft">{activeTitle}</span>
            </div>
            <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-foreground lg:hidden">
              {activeTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="hidden md:block">
              <DataFreshness />
            </div>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="focus-ring group hidden h-8.5 items-center gap-2 rounded-full border border-border bg-surface/70 pl-3 pr-1.5 text-[11.5px] text-muted transition-colors hover:border-border-strong hover:text-foreground-soft sm:flex"
              aria-label="Open command palette"
            >
              <Search className="size-3.5" />
              <span className="w-24 text-left">Ask or jump to…</span>
              <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[9px] font-medium text-muted-2">
                ⌘K
              </kbd>
            </button>
            <Tooltip content={hidden ? "Show amounts" : "Hide amounts for screenshots"}>
              <button
                type="button"
                onClick={togglePrivacy}
                aria-label={hidden ? "Show monetary amounts" : "Hide monetary amounts"}
                aria-pressed={hidden}
                className="focus-ring flex size-8.5 items-center justify-center rounded-full text-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </Tooltip>
            <Tooltip content={isDark ? "Use light theme" : "Use dark theme"}>
              <button
                type="button"
                onClick={() => setTheme(isDark ? "light" : "dark")}
                aria-label="Toggle colour theme"
                className="focus-ring flex size-8.5 items-center justify-center rounded-full text-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
            </Tooltip>
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-[1480px] px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:px-9 lg:pb-14 lg:pt-9">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
          <footer className="mt-14 flex flex-col gap-2 border-t border-border pt-5 text-[10.5px] leading-relaxed text-muted-2 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Dividend Compass · Local-first, read-only portfolio guidance.{" "}
              <span className="text-muted">Not financial advice.</span>
            </span>
            <span className="flex items-center gap-3">
              {meta.data?.demo_mode ? (
                <span className="inline-flex items-center gap-1 text-gold">
                  <FlaskConical className="size-3" /> Demo portfolio
                </span>
              ) : null}
              <Link href="/settings" className="hover:text-muted">
                Privacy &amp; data
              </Link>
            </span>
          </footer>
        </main>
      </div>

      <nav
        aria-label="Mobile primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-1.5 backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4">
          {mobileNav.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-ring flex flex-col items-center gap-1 rounded-xl py-1.5 text-[9.5px] font-medium transition-colors",
                  active ? "text-accent" : "text-muted",
                )}
              >
                <span className={cn("relative flex size-8 items-center justify-center rounded-xl", active && "bg-accent-soft")}>
                  <item.icon className="size-[17px]" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="focus-ring flex flex-col items-center gap-1 rounded-xl py-1.5 text-[9.5px] font-medium text-muted"
          >
            <span className="flex size-8 items-center justify-center">
              <Menu className="size-[17px]" strokeWidth={1.8} />
            </span>
            More
          </button>
        </div>
      </nav>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
      <MobileNavSheet open={menuOpen} onOpenChange={setMenuOpen} />
    </div>
  );
}

export function PageActions({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2">{children}</div>;
}

export function ImportButton() {
  return (
    <Button variant="secondary" asChild>
      <Link href="/import">
        <Upload /> Import
      </Link>
    </Button>
  );
}
