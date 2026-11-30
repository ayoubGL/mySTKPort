"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  FileSpreadsheet,
  Landmark,
  LoaderCircle,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { CompassMark } from "@/components/common/brand";
import { Button } from "@/components/ui/button";
import { Field, Input, Label } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage, type Account, type UserSettings } from "@/lib/api";
import { cn, parseNumber } from "@/lib/utils";

type Step = 1 | 2 | 3 | 4 | 5;
type EntryChoice = "import" | "manual";

type SettingsData = UserSettings & {
  constraints: NonNullable<UserSettings["constraints"]>;
  fee_schedule: NonNullable<UserSettings["fee_schedule"]>;
  benchmark: NonNullable<UserSettings["benchmark"]>;
  assistant: NonNullable<UserSettings["assistant"]>;
  active_account_id: number | null;
};

const STEP_LABELS = ["Account", "Rules & fees", "Data & benchmark", "Review"];

function OnboardingSkeleton() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-4">
        <Skeleton className="mx-auto h-10 w-10 rounded-xl" />
        <Skeleton className="mx-auto h-8 w-64" />
        <Skeleton className="mx-auto h-3 w-80 max-w-full" />
        <Skeleton className="h-14 rounded-2xl" />
        <Skeleton className="h-14 rounded-2xl" />
      </div>
    </div>
  );
}

function Shell({
  step,
  children,
  accountLabel,
  demo,
}: {
  step: number;
  children: React.ReactNode;
  accountLabel?: string;
  demo?: boolean;
}) {
  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 opacity-[0.13] [background-image:radial-gradient(circle_at_20%_20%,#a9e5c8_0,transparent_38%),radial-gradient(circle_at_82%_78%,#d3ad74_0,transparent_40%)]" />
        <div className="relative px-10 pb-10 pt-9">
          <Link href="/" className="focus-ring inline-flex items-center gap-2.5 rounded-xl">
            <span className="flex size-9 items-center justify-center rounded-[12px] border border-white/10 bg-white/8 text-[#d7f1e2]">
              <CompassMark size={21} />
            </span>
            <span>
              <span className="block text-[14px] font-semibold tracking-[-0.02em]">
                Dividend Compass
              </span>
              <span className="mt-0.5 block text-[8.5px] font-medium uppercase tracking-[0.18em] text-sidebar-muted">
                Private portfolio
              </span>
            </span>
          </Link>
          <div className="mt-20 max-w-[25rem]">
            <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[#9ed3bb]">
              First-run setup
            </div>
            <h1 className="mt-4 font-display text-[44px] font-medium leading-[1.04] tracking-[-0.04em] text-sidebar-foreground">
              Set the rules before the market sets the mood.
            </h1>
            <p className="mt-4 text-[12.5px] leading-[1.75] text-sidebar-muted">
              Three minutes now saves you from reactive decisions later. Everything stays on this
              machine — no broker login, no orders, no credentials.
            </p>
          </div>
        </div>
        <div className="relative px-10 pb-12">
          <ol className="space-y-1">
            {["Account & budget", "Guardrails & fees", "Data & benchmark", "Review"].map(
              (label, index) => {
                const indexZero = index + 1;
                const done = step > indexZero;
                const active = step === indexZero;
                return (
                  <li
                    key={label}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[11px]",
                      active && "bg-white/[0.08] text-sidebar-foreground",
                      !active && !done && "text-sidebar-muted/70",
                      done && "text-sidebar-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-5 items-center justify-center rounded-full border text-[8.5px] font-semibold",
                        active && "border-[#9ed3bb] bg-[#9ed3bb]/15 text-[#bdebd4]",
                        done && "border-[#9ed3bb]/20 bg-[#9ed3bb]/10 text-[#9ed3bb]",
                        !active && !done && "border-white/10",
                      )}
                    >
                      {done ? <Check className="size-2.5" /> : indexZero}
                    </span>
                    <span className="flex-1">{label}</span>
                    {active ? <span className="size-1.5 rounded-full bg-[#9ed3bb]" /> : null}
                  </li>
                );
              },
            )}
          </ol>
          <div className="mt-8 flex items-start gap-2.5 border-t border-white/10 pt-5 text-[9.5px] leading-relaxed text-sidebar-muted/75">
            <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-[#9ed3bb]/80" />
            <span>
              Local-first by design. The API binds to 127.0.0.1. Optional market-data and AI calls
              never receive your broker credentials or BankID.
            </span>
          </div>
        </div>
      </aside>

      <main className="flex min-h-dvh flex-col">
        <header className="flex h-[64px] items-center justify-between border-b border-border/70 px-4 sm:px-8 lg:px-12">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-[10px] bg-sidebar text-[#d7f1e2]">
              <CompassMark size={18} />
            </span>
            <span className="text-[13px] font-semibold tracking-[-0.02em]">Dividend Compass</span>
          </Link>
          <div className="hidden items-center gap-2 text-[10px] text-muted lg:flex">
            <span className="text-muted-2">Workspace</span>
            <span>/</span>
            <span className="text-foreground-soft">First-run setup</span>
          </div>
          <div className="flex items-center gap-2">
            {demo ? (
              <span className="rounded-full border border-gold/20 bg-gold-soft px-2 py-1 text-[8.5px] font-medium text-gold">
                Demo data
              </span>
            ) : null}
            {accountLabel ? (
              <span className="hidden text-[9px] text-muted-2 sm:inline">{accountLabel}</span>
            ) : null}
            <span className="rounded-full border border-border bg-card px-2 py-1 text-[9px] text-muted">
              Step {Math.min(step, 4)} of 4
            </span>
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
          <div className="w-full max-w-[42rem]">{children}</div>
        </div>
      </main>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/70 py-3 last:border-0">
      <span className="text-[10px] text-muted">{label}</span>
      <span className="max-w-[65%] text-right text-[10.5px] font-medium text-foreground-soft">
        {value}
      </span>
    </div>
  );
}

export default function OnboardingPage() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: api.settings, staleTime: 30_000 });
  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: api.accounts, staleTime: 30_000 });
  const metaQuery = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: 30_000 });

  const [step, setStep] = useState<Step>(1);
  const [busy, setBusy] = useState(false);
  const [accountType, setAccountType] = useState<"ASK" | "REGULAR">("ASK");
  const [accountName, setAccountName] = useState("My dividend portfolio");
  const [budget, setBudget] = useState("1000");
  const [account, setAccount] = useState<Account | null>(null);
  const [maxStock, setMaxStock] = useState("35");
  const [maxSector, setMaxSector] = useState("50");
  const [minHoldings, setMinHoldings] = useState("8");
  const [feesEntered, setFeesEntered] = useState(false);
  const [fixedFee, setFixedFee] = useState("0");
  const [feeBps, setFeeBps] = useState("0");
  const [minFee, setMinFee] = useState("0");
  const [maxFee, setMaxFee] = useState("");
  const [benchmarkEnabled, setBenchmarkEnabled] = useState(true);
  const [benchmarkTicker, setBenchmarkTicker] = useState("SCHD");
  const [benchmarkName, setBenchmarkName] = useState("US dividend ETF");
  const [assistantEnabled, setAssistantEnabled] = useState(true);
  const [entryChoice, setEntryChoice] = useState<EntryChoice>("import");
  const [complete, setComplete] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const settings = settingsQuery.data as SettingsData | undefined;
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const meta = metaQuery.data;

  useEffect(() => {
    if (hydrated || !settings) return;
    const existing = accounts.find((item) => !item.archived) ?? null;
    setBudget(settings.monthly_budget);
    setMaxStock(String(Number(settings.constraints.max_stock_weight) * 100));
    setMaxSector(String(Number(settings.constraints.max_sector_weight) * 100));
    setMinHoldings(String(settings.constraints.min_holdings));
    setBenchmarkEnabled(settings.benchmark.enabled);
    setBenchmarkTicker(settings.benchmark.ticker ?? "SCHD");
    setBenchmarkName(settings.benchmark.name ?? "US dividend ETF");
    setAssistantEnabled(settings.assistant.enabled);
    if (existing) {
      setAccount(existing);
      setAccountType(existing.type === "REGULAR" ? "REGULAR" : "ASK");
      setAccountName(existing.name);
    }
    setHydrated(true);
  }, [accounts, hydrated, settings]);

  if (settingsQuery.isPending || accountsQuery.isPending || metaQuery.isPending) {
    return <OnboardingSkeleton />;
  }
  if (settingsQuery.isError || accountsQuery.isError || metaQuery.isError) {
    return (
      <Shell step={1}>
        <div className="rounded-card border border-danger/20 bg-danger-soft/60 p-6 text-center">
          <CircleAlert className="mx-auto size-5 text-danger" />
          <h1 className="mt-3 text-[20px] font-semibold text-foreground">Setup cannot load</h1>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            {errorMessage(settingsQuery.error ?? accountsQuery.error ?? metaQuery.error)}
          </p>
          <Button className="mt-4" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      </Shell>
    );
  }

  if (meta?.onboarding_completed || complete) {
    return (
      <Shell step={5} demo={meta?.demo_mode}>
        <div className="rounded-[28px] border border-border bg-card p-7 shadow-float sm:p-9">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-healthy-soft text-healthy">
            <BadgeCheck className="size-6" />
          </div>
          <h1 className="mt-5 font-display text-[36px] font-medium leading-tight tracking-[-0.035em] text-foreground">
            Your workspace is ready.
          </h1>
          <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed text-muted">
            The rules are set. Now bring in a portfolio — or look around the empty workspace first.
            Nothing is connected to a broker.
          </p>
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            <Link
              href="/import"
              className="group rounded-2xl border border-border bg-surface/45 p-4 transition-colors hover:border-accent/25 hover:bg-card"
            >
              <span className="flex size-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Upload className="size-4" />
              </span>
              <span className="mt-2.5 block text-[12px] font-medium text-foreground">
                Import a statement
              </span>
              <span className="mt-1 block text-[9.5px] leading-relaxed text-muted">
                CSV or XLSX. Detect, map, preview, then commit. Batch undo is available.
              </span>
            </Link>
            <Link
              href="/portfolio"
              className="group rounded-2xl border border-border bg-surface/45 p-4 transition-colors hover:border-accent/25 hover:bg-card"
            >
              <span className="flex size-8 items-center justify-center rounded-xl bg-surface text-muted">
                <Plus className="size-4" />
              </span>
              <span className="mt-2.5 block text-[12px] font-medium text-foreground">
                Add a transaction
              </span>
              <span className="mt-1 block text-[9.5px] leading-relaxed text-muted">
                Enter a buy, sell, deposit or dividend manually from the portfolio page.
              </span>
            </Link>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button asChild>
              <Link href={entryChoice === "manual" ? "/portfolio" : "/import"}>
                Continue to {entryChoice === "manual" ? "portfolio" : "import"} <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/">Explore the workspace</Link>
            </Button>
            <Link
              href="/settings"
              className="ml-auto text-[9.5px] text-muted transition-colors hover:text-accent"
            >
              Review settings <ChevronRight className="inline size-3" />
            </Link>
          </div>
          <div className="mt-6 border-t border-border pt-4 text-[9px] leading-relaxed text-muted-2">
            The app is read-only and advisory. It will never place an order or ask for BankID.
          </div>
        </div>
      </Shell>
    );
  }

  const existing = account ?? accounts.find((item) => !item.archived) ?? null;

  async function createAccount() {
    if (!accountName.trim()) {
      toast.error("Give the account a name.");
      return false;
    }
    if (existing) {
      setAccount(existing);
      return true;
    }
    const created = await api.createAccount({
      name: accountName.trim(),
      type: accountType,
      base_currency: "NOK",
    });
    setAccount(created);
    void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    return true;
  }

  async function saveStepOne() {
    if (parseNumber(budget) <= 0) {
      toast.error("Enter a positive monthly budget.");
      return false;
    }
    setBusy(true);
    try {
      const ready = await createAccount();
      if (!ready) return false;
      const current = await api.settings();
      await api.patchSettings({
        active_account_id:
          account?.id ?? existing?.id ?? (current as SettingsData).active_account_id ?? null,
        monthly_budget: budget,
      });
      setStep(2);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveStepTwo() {
    setBusy(true);
    try {
      const feePatch = feesEntered
        ? {
            fee_schedule: {
              currency: "NOK",
              entered_by_user: true,
              fixed_fee: fixedFee,
              rate_bps: feeBps,
              minimum_fee: minFee,
              maximum_fee: maxFee === "" ? null : maxFee,
              notes: "Entered during first-run setup. Verify against your broker.",
            },
          }
        : {};
      await api.patchSettings({
        constraints: {
          max_stock_weight: String(Number(maxStock) / 100),
          max_sector_weight: String(Number(maxSector) / 100),
          min_holdings: Number(minHoldings),
        },
        ...feePatch,
      });
      setStep(3);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveStepThree() {
    if (benchmarkEnabled && !benchmarkTicker.trim()) {
      toast.error("Enter a benchmark ticker or turn the comparison off.");
      return false;
    }
    setBusy(true);
    try {
      await api.patchSettings({
        benchmark: {
          enabled: benchmarkEnabled,
          ticker: benchmarkEnabled ? benchmarkTicker.trim().toUpperCase() : null,
          name: benchmarkEnabled ? benchmarkName.trim() || benchmarkTicker.trim().toUpperCase() : null,
        },
        assistant: { enabled: assistantEnabled },
      });
      setStep(4);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      await api.patchSettings({ onboarding_completed: true });
      setComplete(true);
      void queryClient.invalidateQueries({ queryKey: ["meta"] });
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      toast.success("Setup complete");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const active = account ?? existing;
  const stepProgress = (step - 1) / 4;

  return (
    <Shell step={step} demo={meta?.demo_mode} accountLabel={active?.name ?? undefined}>
      <div className="mb-4 lg:hidden">
        <div className="flex items-center justify-between text-[9px] text-muted">
          <span>
            Step {Math.min(step, 4)} · {STEP_LABELS[Math.min(step, 4) - 1]}
          </span>
          <span>≈ 3 minutes</span>
        </div>
        <Progress value={stepProgress} className="mt-2" />
      </div>

      <div className="rounded-[28px] border border-border bg-card p-5 shadow-float sm:p-8">
        {step === 1 ? (
          <>
            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent">
              <Wallet className="size-3.5" /> Step 1 · Account
            </div>
            <h1 className="mt-3 font-display text-[32px] font-medium leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[38px]">
              Where does this money live?
            </h1>
            <p className="mt-2 max-w-xl text-[12px] leading-relaxed text-muted">
              Choose the account type so tax estimates are meaningful. Account type never changes
              what the app can access: it only reads what you import.
            </p>

            <div className="mt-5">
              <Label>Account type</Label>
              {active ? (
                <div className="rounded-xl border border-border bg-surface/45 px-3.5 py-3 text-[11px] text-foreground-soft">
                  {active.type === "ASK" ? "ASK — aksjesparekonto" : "Regular share account"}{" "}
                  <span className="text-[9px] text-muted-2">
                    (existing account; type cannot be changed here)
                  </span>
                </div>
              ) : (
                <Segmented<"ASK" | "REGULAR">
                  value={accountType}
                  onChange={(value) => {
                    setAccountType(value);
                  }}
                  options={[
                    { value: "ASK", label: "ASK" },
                    { value: "REGULAR", label: "Regular share account" },
                  ]}
                />
              )}
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-2">
                ASK defers dividend and gain tax until withdrawal above net contributions. Regular
                accounts are taxed annually. Estimates only.
              </p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field
                label="Account name"
                htmlFor="onboard-account-name"
                hint={active ? "Existing local account selected" : "Private to this device"}
              >
                <Input
                  id="onboard-account-name"
                  value={accountName}
                  onChange={(event) => setAccountName(event.target.value)}
                  disabled={Boolean(active)}
                  maxLength={120}
                />
              </Field>
              <Field label="Monthly contribution (NOK)" htmlFor="onboard-budget" hint="1,000 NOK in the brief; change yours">
                <Input
                  id="onboard-budget"
                  type="number"
                  min={1}
                  max={1_000_000}
                  step="100"
                  value={budget}
                  onChange={(event) => setBudget(event.target.value)}
                  className="numeric"
                />
              </Field>
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-surface/45 px-3.5 py-3 text-[9.5px] leading-relaxed text-muted">
              <Landmark className="mt-0.5 size-3.5 shrink-0 text-accent" />
              <span>
                Support for multiple accounts exists. The active account drives the monthly plan;
                performance is shown across your local accounts unless you filter it.
              </span>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <span className="text-[9px] text-muted-2">No external account connection.</span>
              <Button onClick={() => void saveStepOne()} disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" /> : null}
                Continue <ArrowRight />
              </Button>
            </div>
          </>
        ) : step === 2 ? (
          <>
            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent">
              <ShieldCheck className="size-3.5" /> Step 2 · Rules & fees
            </div>
            <h1 className="mt-3 font-display text-[32px] font-medium leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[38px]">
              Put a fence around the plan.
            </h1>
            <p className="mt-2 max-w-xl text-[12px] leading-relaxed text-muted">
              The engine will not cross these caps. Fees are applied to whole-share purchases; no
              schedule is assumed for you.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <Field label="Max single stock" htmlFor="onboard-max-stock" hint="Percent">
                <Input
                  id="onboard-max-stock"
                  type="number"
                  min={1}
                  max={100}
                  value={maxStock}
                  onChange={(event) => setMaxStock(event.target.value)}
                  className="numeric"
                />
              </Field>
              <Field label="Max sector" htmlFor="onboard-max-sector" hint="Percent">
                <Input
                  id="onboard-max-sector"
                  type="number"
                  min={1}
                  max={100}
                  value={maxSector}
                  onChange={(event) => setMaxSector(event.target.value)}
                  className="numeric"
                />
              </Field>
              <Field label="Minimum holdings" htmlFor="onboard-min-holdings">
                <Input
                  id="onboard-min-holdings"
                  type="number"
                  min={1}
                  max={100}
                  value={minHoldings}
                  onChange={(event) => setMinHoldings(event.target.value)}
                  className="numeric"
                />
              </Field>
            </div>

            <div className="mt-4 rounded-xl border border-border bg-surface/35 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] font-medium text-foreground">Broker fee schedule</div>
                  <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                    Fixed, percentage, minimum and optional maximum. Leave it unacknowledged if you
                    do not have the list handy.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-[9px] text-muted">
                  I have the official schedule
                  <Switch checked={feesEntered} onCheckedChange={setFeesEntered} label="I have the official fee schedule" />
                </label>
              </div>
              {feesEntered ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-4">
                  <Field label="Fixed" htmlFor="onboard-fee-fixed">
                    <Input id="onboard-fee-fixed" type="number" min={0} value={fixedFee} onChange={(event) => setFixedFee(event.target.value)} className="numeric" />
                  </Field>
                  <Field label="Rate bps" htmlFor="onboard-fee-bps">
                    <Input id="onboard-fee-bps" type="number" min={0} max={500} step="0.1" value={feeBps} onChange={(event) => setFeeBps(event.target.value)} className="numeric" />
                  </Field>
                  <Field label="Minimum" htmlFor="onboard-fee-min">
                    <Input id="onboard-fee-min" type="number" min={0} value={minFee} onChange={(event) => setMinFee(event.target.value)} className="numeric" />
                  </Field>
                  <Field label="Maximum" htmlFor="onboard-fee-max" hint="Optional">
                    <Input id="onboard-fee-max" type="number" min={0} value={maxFee} onChange={(event) => setMaxFee(event.target.value)} placeholder="No cap" className="numeric" />
                  </Field>
                </div>
              ) : (
                <p className="mt-2 flex items-center gap-1.5 text-[9px] text-muted-2">
                  <CircleAlert className="size-3 text-watch" />
                  Fee drag will be shown as incomplete until you confirm a schedule.
                </p>
              )}
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(1)} disabled={busy}>
                <ArrowLeft /> Back
              </Button>
              <Button onClick={() => void saveStepTwo()} disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" /> : null}
                Continue <ArrowRight />
              </Button>
            </div>
          </>
        ) : step === 3 ? (
          <>
            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent">
              <Sparkles className="size-3.5" /> Step 3 · Data & benchmark
            </div>
            <h1 className="mt-3 font-display text-[32px] font-medium leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[38px]">
              Give the numbers something to measure.
            </h1>
            <p className="mt-2 max-w-xl text-[12px] leading-relaxed text-muted">
              A benchmark is optional. Your assistant can be disabled; it is never required for
              analysis. Market data is fetched from public sources only.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Benchmark ticker" htmlFor="onboard-benchmark-ticker" hint="Yahoo format, e.g. SCHD">
                  <Input
                    id="onboard-benchmark-ticker"
                    value={benchmarkTicker}
                    onChange={(event) => setBenchmarkTicker(event.target.value.toUpperCase())}
                    disabled={!benchmarkEnabled}
                    placeholder="SCHD"
                  />
                </Field>
                <Field label="Display name" htmlFor="onboard-benchmark-name">
                  <Input
                    id="onboard-benchmark-name"
                    value={benchmarkName}
                    onChange={(event) => setBenchmarkName(event.target.value)}
                    disabled={!benchmarkEnabled}
                    placeholder="US dividend ETF"
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/40 px-3 py-2.5 sm:flex-col sm:justify-center">
                <span className="text-[9px] text-muted">Compare</span>
                <Switch checked={benchmarkEnabled} onCheckedChange={setBenchmarkEnabled} label="Enable a benchmark comparison" />
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3.5 py-3">
              <div className="flex items-start gap-2">
                <Bot className="mt-0.5 size-3.5 text-accent" />
                <div>
                  <div className="text-[10.5px] font-medium text-foreground">Optional grounded assistant</div>
                  <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                    Tool-only facts and inspectable context. You can enable it later in Settings.
                  </p>
                </div>
              </div>
              <Switch checked={assistantEnabled} onCheckedChange={setAssistantEnabled} label="Enable assistant" />
            </div>

            <div className="mt-4">
              <Label>How will you add holdings?</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setEntryChoice("import")}
                  className={cn(
                    "focus-ring rounded-xl border px-3.5 py-3 text-left transition-colors",
                    entryChoice === "import"
                      ? "border-accent/30 bg-accent-soft/60"
                      : "border-border bg-surface/40 hover:border-border-strong",
                  )}
                >
                  <span className="flex items-center gap-2 text-[10.5px] font-medium text-foreground">
                    <Upload className="size-3.5 text-accent" /> Import a statement
                  </span>
                  <span className="mt-1 block text-[9px] leading-relaxed text-muted">
                    CSV or XLSX with detection, mapping and a commit preview. Recommended.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setEntryChoice("manual")}
                  className={cn(
                    "focus-ring rounded-xl border px-3.5 py-3 text-left transition-colors",
                    entryChoice === "manual"
                      ? "border-accent/30 bg-accent-soft/60"
                      : "border-border bg-surface/40 hover:border-border-strong",
                  )}
                >
                  <span className="flex items-center gap-2 text-[10.5px] font-medium text-foreground">
                    <FileSpreadsheet className="size-3.5 text-accent" /> Enter manually
                  </span>
                  <span className="mt-1 block text-[9px] leading-relaxed text-muted">
                    Add holdings and cash flows one at a time. Good for a small starting portfolio.
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(2)} disabled={busy}>
                <ArrowLeft /> Back
              </Button>
              <Button onClick={() => void saveStepThree()} disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" /> : null}
                Review setup <ArrowRight />
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent">
              <Check className="size-3.5" /> Step 4 · Review
            </div>
            <h1 className="mt-3 font-display text-[32px] font-medium leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[38px]">
              Nothing hidden. Nothing connected.
            </h1>
            <p className="mt-2 max-w-xl text-[12px] leading-relaxed text-muted">
              Confirm the rules before the first plan. You can change every one later in Settings.
            </p>

            <div className="mt-5 rounded-2xl border border-border bg-surface/35 px-4 py-1">
              <ReviewRow label="Account" value={active?.name ?? accountName} />
              <ReviewRow label="Account type" value={accountType === "ASK" ? "ASK (aksjesparekonto)" : "Regular share account"} />
              <ReviewRow label="Monthly contribution" value={`${budget} NOK`} />
              <ReviewRow label="Guardrails" value={`Max stock ${maxStock}% · max sector ${maxSector}% · min ${minHoldings} holdings`} />
              <ReviewRow
                label="Fee schedule"
                value={
                  feesEntered
                    ? "Acknowledged by you"
                    : settings?.fee_schedule.entered_by_user
                      ? "Keeping your existing schedule"
                      : "Skipped · marked unconfirmed"
                }
              />
              <ReviewRow
                label="Benchmark"
                value={benchmarkEnabled ? `${benchmarkTicker || "—"} ${benchmarkName ? `· ${benchmarkName}` : ""}` : "Off"}
              />
              <ReviewRow label="Assistant" value={assistantEnabled ? "Enabled" : "Disabled"} />
              <ReviewRow label="First data entry" value={entryChoice === "import" ? "Import a statement" : "Manual transaction"} />
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-surface/35 px-3 py-2.5 text-[9px] leading-relaxed text-muted">
              <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-accent" />
              No orders, no broker connection, no BankID. Market data and the optional assistant are
              configured separately from your account access.
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(3)} disabled={busy}>
                <ArrowLeft /> Back
              </Button>
              <Button onClick={() => void finish()} disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" /> : null}
                Finish setup <Check />
              </Button>
            </div>
          </>
        )}
      </div>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-[8.5px] text-muted-2">
        <LockKeyhole className="size-2.5" /> Local-first. Read-only. Not financial advice.
      </p>
    </Shell>
  );
}
