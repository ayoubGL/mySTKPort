"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BadgeCheck,
  Bot,
  Check,
  ChevronRight,
  Clock3,
  CircleAlert,
  Coins,
  Database,
  Download,
  Eye,
  FileCheck2,
  HardDriveDownload,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  SunMoon,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  api,
  errorMessage,
  type Account,
  type AccountCreate,
  type BackupFile,
  type Meta,
  type ProviderStatus,
  type UserSettings,
} from "@/lib/api";
import { usePrivacy } from "@/providers/privacy-provider";
import { cn, formatDate, formatDateTime, formatNOK, parseNumber } from "@/lib/utils";

type RawConstraints = NonNullable<UserSettings["constraints"]>;
type Constraints = Omit<RawConstraints, "core"> & {
  core: NonNullable<RawConstraints["core"]>;
};
type FeeSchedule = NonNullable<UserSettings["fee_schedule"]>;
type RawTaxSettings = NonNullable<UserSettings["tax"]>;
type TaxParameter = NonNullable<RawTaxSettings["parameters"]>[number];
type TaxSettings = Omit<RawTaxSettings, "parameters"> & {
  parameters: TaxParameter[];
};
type Benchmark = NonNullable<UserSettings["benchmark"]>;
type ProjectionSettings = NonNullable<UserSettings["projections"]>;
type AssistantSettings = NonNullable<UserSettings["assistant"]>;
type ProviderSettings = NonNullable<UserSettings["providers"]>;
type SettingsData = Omit<
  UserSettings,
  | "constraints"
  | "fee_schedule"
  | "tax"
  | "benchmark"
  | "projections"
  | "assistant"
  | "providers"
  | "active_account_id"
> & {
  constraints: Constraints;
  fee_schedule: FeeSchedule;
  tax: TaxSettings;
  benchmark: Benchmark;
  projections: ProjectionSettings;
  assistant: AssistantSettings;
  providers: ProviderSettings;
  active_account_id: number | null;
};

type DataStatus = Awaited<ReturnType<typeof api.dataStatusTyped>>;
type SaveFn = (key: string, patch: Record<string, unknown>) => Promise<boolean>;

const NAV = [
  { id: "account", label: "Account & budget", icon: Wallet },
  { id: "guardrails", label: "Guardrails", icon: ShieldCheck },
  { id: "fees", label: "Broker fees", icon: Coins },
  { id: "tax", label: "Tax parameters", icon: FileCheck2 },
  { id: "benchmark", label: "Benchmark & projections", icon: Sparkles },
  { id: "providers", label: "Data providers", icon: Database },
  { id: "assistant", label: "Assistant", icon: Bot },
  { id: "appearance", label: "Appearance", icon: SunMoon },
  { id: "backups", label: "Backups", icon: HardDriveDownload },
];

function SettingsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-9 w-96 max-w-full" />
        <Skeleton className="mt-3 h-3 w-[34rem] max-w-full" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <Skeleton className="h-[360px] rounded-card" />
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-[220px] rounded-card" />
          ))}
        </div>
      </div>
    </div>
  );
}

function Section({
  id,
  icon,
  eyebrow,
  title,
  description,
  children,
  footer,
  aside,
}: {
  id: string;
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 rounded-card border border-border bg-card shadow-soft"
    >
      <header className="flex flex-wrap items-start gap-3 border-b border-border/75 px-4 py-4 sm:px-5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-accent [&_svg]:size-4">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[8.5px] font-semibold uppercase tracking-[0.12em] text-muted-2">
            {eyebrow}
          </div>
          <h2 className="mt-0.5 text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            {title}
          </h2>
          <p className="mt-1 max-w-2xl text-[10.5px] leading-relaxed text-muted">{description}</p>
        </div>
        {aside}
      </header>
      <div className="px-4 py-4 sm:px-5">{children}</div>
      {footer ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/75 bg-surface/25 px-4 py-3 sm:px-5">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

function SaveButton({
  saving,
  onClick,
  label = "Save changes",
}: {
  saving: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <Button size="sm" onClick={onClick} disabled={saving}>
      {saving ? <LoaderCircle className="animate-spin" /> : <Save />}
      {saving ? "Saving…" : label}
    </Button>
  );
}

function pct(value: string): string {
  return String(Number((parseNumber(value) * 100).toFixed(6)));
}

function fractional(value: string): string {
  return String(Number((parseNumber(value) / 100).toFixed(8)));
}


/* ---------------------------------------------------------------------------
 * Account & budget
 * ------------------------------------------------------------------------- */

function AccountBudgetSection({
  settings,
  accounts,
  meta,
  save,
  saving,
}: {
  settings: SettingsData;
  accounts: Account[];
  meta?: Meta;
  save: SaveFn;
  saving: string | null;
}) {
  const queryClient = useQueryClient();
  const [activeAccount, setActiveAccount] = useState<string>(
    String(settings.active_account_id ?? accounts.find((item) => !item.archived)?.id ?? ""),
  );
  const [budget, setBudget] = useState(settings.monthly_budget);
  const [localAccounts, setLocalAccounts] = useState(accounts);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"ASK" | "REGULAR">("ASK");
  const [creating, setCreating] = useState(false);

  async function persist() {
    const ok = await save("account", {
      active_account_id: activeAccount ? Number(activeAccount) : null,
      monthly_budget: budget,
    });
    if (ok) {
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
    }
  }

  async function createAccount() {
    if (!newName.trim()) {
      toast.error("Give the account a name.");
      return;
    }
    setCreating(true);
    try {
      const payload: AccountCreate = {
        name: newName.trim(),
        type: newType,
        base_currency: "NOK",
      };
      const account = await api.createAccount(payload);
      setLocalAccounts((current) => [...current, account]);
      setActiveAccount(String(account.id));
      setAddOpen(false);
      setNewName("");
      toast.success("Account added", {
        description: "Save the account section to make it the active account.",
      });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Section
      id="account"
      icon={<Wallet />}
      eyebrow="Setup"
      title="Account, budget and cadence"
      description="The budget is the amount the monthly engine may deploy. It never moves money or contacts your broker."
      footer={
        <>
          <span className="text-[9px] text-muted-2">
            {meta?.demo_mode ? "Demo data · fictional portfolio" : "Local account configuration"}
          </span>
          <SaveButton
            saving={saving === "account"}
            onClick={() => void persist()}
            label="Save account"
          />
        </>
      }
      aside={
        <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
          <Plus /> Account
        </Button>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)]">
        <div>
          <Label>Active account</Label>
          <div className="space-y-1.5">
            {localAccounts.length ? (
              localAccounts
                .filter((account) => !account.archived)
                .map((account) => {
                  const selected = String(account.id) === activeAccount;
                  return (
                    <button
                      key={account.id}
                      type="button"
                      onClick={() => setActiveAccount(String(account.id))}
                      className={cn(
                        "focus-ring flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                        selected
                          ? "border-accent/30 bg-accent-soft/65"
                          : "border-border bg-surface/40 hover:border-border-strong",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-7 items-center justify-center rounded-lg",
                          selected ? "bg-accent text-accent-foreground" : "bg-card text-muted",
                        )}
                      >
                        {selected ? <Check className="size-3.5" /> : <UserRound className="size-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-medium text-foreground">
                          {account.name}
                        </span>
                        <span className="mt-0.5 block text-[9px] text-muted">
                          {account.type === "ASK" ? "ASK — aksjesparekonto" : "Regular share account"} ·{" "}
                          {account.base_currency}
                          {account.is_demo ? " · demo" : ""}
                        </span>
                      </span>
                      {selected ? (
                        <Badge variant="accent" className="px-1.5 py-0.5 text-[8px]">
                          Active
                        </Badge>
                      ) : null}
                    </button>
                  );
                })
            ) : (
              <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-[10.5px] text-muted">
                No accounts yet. Add one to start.
              </div>
            )}
          </div>
          <p className="mt-2 text-[9px] leading-relaxed text-muted-2">
            Account type affects tax estimates only. The app is read-only for every account.
          </p>
        </div>
        <div>
          <Field label="Monthly contribution (NOK)" htmlFor="monthly-budget" hint="The engine may deploy this at most.">
            <Input
              id="monthly-budget"
              type="number"
              min={1}
              max={1_000_000}
              step="100"
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              className="numeric"
            />
          </Field>
          <div className="mt-3 rounded-xl border border-border bg-surface/45 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[9px] font-medium text-muted">
              <RefreshCw className="size-3" /> Monthly cadence
            </div>
            <p className="mt-1 text-[9.5px] leading-relaxed text-muted-2">
              The app does not schedule transfers. It calculates a whole-share plan when you ask.
              No broker authentication is used.
            </p>
          </div>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>Add a local account</DialogTitle>
          <DialogDescription>
            This creates a bookkeeping account only. Nothing is linked to Nordnet or BankID.
          </DialogDescription>
          <div className="mt-4 space-y-3">
            <Field label="Name" htmlFor="new-account-name">
              <Input
                id="new-account-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="My Nordnet ASK"
              />
            </Field>
            <div>
              <Label>Account type</Label>
              <Segmented<"ASK" | "REGULAR">
                value={newType}
                onChange={setNewType}
                options={[
                  { value: "ASK", label: "ASK" },
                  { value: "REGULAR", label: "Regular" },
                ]}
              />
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-2">
                ASK taxation defers gains and dividends until withdrawal above contributions.
              </p>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button onClick={() => void createAccount()} disabled={creating}>
              {creating ? <LoaderCircle className="animate-spin" /> : <Plus />}
              Add account
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Guardrails
 * ------------------------------------------------------------------------- */

function GuardrailsSection({
  constraints,
  save,
  saving,
}: {
  constraints: Constraints;
  save: SaveFn;
  saving: string | null;
}) {
  const [maxStock, setMaxStock] = useState(pct(constraints.max_stock_weight));
  const [maxSector, setMaxSector] = useState(pct(constraints.max_sector_weight));
  const [maxForeign, setMaxForeign] = useState(pct(constraints.max_foreign_currency_weight));
  const [minHoldings, setMinHoldings] = useState(String(constraints.min_holdings));
  const [minHealth, setMinHealth] = useState<"WATCH" | "HEALTHY">(
    constraints.min_health_to_add === "HEALTHY" ? "HEALTHY" : "WATCH",
  );
  const [allowRedFlags, setAllowRedFlags] = useState(constraints.allow_red_flag_holdings);
  const [coreEnabled, setCoreEnabled] = useState(constraints.core.enabled);
  const [coreTicker, setCoreTicker] = useState(constraints.core.ticker ?? "");
  const [coreName, setCoreName] = useState(constraints.core.name ?? "");
  const [coreTarget, setCoreTarget] = useState(Math.round(parseNumber(constraints.core.target_weight) * 100));

  async function persist() {
    await save("guardrails", {
      constraints: {
        max_stock_weight: fractional(maxStock),
        max_sector_weight: fractional(maxSector),
        max_foreign_currency_weight: fractional(maxForeign),
        min_holdings: Number(minHoldings),
        min_health_to_add: minHealth,
        allow_red_flag_holdings: allowRedFlags,
        core: {
          enabled: coreEnabled,
          ticker: coreTicker.trim() || null,
          name: coreName.trim() || null,
          target_weight: String(coreTarget / 100),
        },
      },
    });
  }

  return (
    <Section
      id="guardrails"
      icon={<ShieldCheck />}
      eyebrow="Policy"
      title="Hard guardrails for the allocation engine"
      description="These are enforced by deterministic code. The engine may recommend no action rather than break them."
      footer={
        <>
          <p className="max-w-md text-[9px] leading-relaxed text-muted-2">
            Percentages are of the whole portfolio. Sector caps must be at least as large as the
            single-stock cap.
          </p>
          <SaveButton
            saving={saving === "guardrails"}
            onClick={() => void persist()}
            label="Save guardrails"
          />
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Max single stock" htmlFor="max-stock" hint="Percent">
          <div className="relative">
            <Input
              id="max-stock"
              type="number"
              min={1}
              max={100}
              step="1"
              value={maxStock}
              onChange={(event) => setMaxStock(event.target.value)}
              className="numeric pr-8"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">%</span>
          </div>
        </Field>
        <Field label="Max sector" htmlFor="max-sector" hint="Percent">
          <div className="relative">
            <Input
              id="max-sector"
              type="number"
              min={1}
              max={100}
              step="1"
              value={maxSector}
              onChange={(event) => setMaxSector(event.target.value)}
              className="numeric pr-8"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">%</span>
          </div>
        </Field>
        <Field label="Max foreign currency" htmlFor="max-foreign" hint="Percent">
          <div className="relative">
            <Input
              id="max-foreign"
              type="number"
              min={1}
              max={100}
              step="1"
              value={maxForeign}
              onChange={(event) => setMaxForeign(event.target.value)}
              className="numeric pr-8"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">%</span>
          </div>
        </Field>
        <Field label="Minimum holdings" htmlFor="min-holdings">
          <Input
            id="min-holdings"
            type="number"
            min={1}
            max={100}
            value={minHoldings}
            onChange={(event) => setMinHoldings(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Minimum health to add" htmlFor="min-health">
          <Select
            id="min-health"
            value={minHealth}
            onChange={(event) => setMinHealth(event.target.value === "HEALTHY" ? "HEALTHY" : "WATCH")}
          >
            <option value="WATCH">WATCH or better</option>
            <option value="HEALTHY">HEALTHY only</option>
          </Select>
          <p className="mt-1 text-[9px] text-muted-2">Red flags can never receive new money.</p>
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
          <div>
            <div className="text-[10px] font-medium text-foreground">Allow existing red flags</div>
            <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
              Keep them visible; never fund them.
            </p>
          </div>
          <Switch
            checked={allowRedFlags}
            onCheckedChange={setAllowRedFlags}
            label="Allow existing red-flag holdings"
          />
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-border bg-surface/35 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-medium text-foreground">Conviction overweight (optional)</div>
            <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
              Let the allocation engine target one explicitly chosen holding above the default.
            </p>
          </div>
          <Switch checked={coreEnabled} onCheckedChange={setCoreEnabled} label="Enable core holding" />
        </div>
        {coreEnabled ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Field label="Ticker" htmlFor="core-ticker">
              <Input
                id="core-ticker"
                value={coreTicker}
                onChange={(event) => setCoreTicker(event.target.value.toUpperCase())}
                placeholder="EQNR.OL"
              />
            </Field>
            <Field label="Name (optional)" htmlFor="core-name">
              <Input id="core-name" value={coreName} onChange={(event) => setCoreName(event.target.value)} />
            </Field>
            <Field label="Target weight" htmlFor="core-target">
              <div className="relative">
                <Input
                  id="core-target"
                  type="number"
                  min={0}
                  max={100}
                  step="1"
                  value={coreTarget}
                  onChange={(event) => setCoreTarget(Number(event.target.value))}
                  className="numeric pr-8"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">%</span>
              </div>
            </Field>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Fees
 * ------------------------------------------------------------------------- */

function FeesSection({
  fee,
  save,
  saving,
}: {
  fee: FeeSchedule;
  save: SaveFn;
  saving: string | null;
}) {
  const [entered, setEntered] = useState(fee.entered_by_user);
  const [fixed, setFixed] = useState(fee.fixed_fee);
  const [bps, setBps] = useState(fee.rate_bps);
  const [minimum, setMinimum] = useState(fee.minimum_fee);
  const [maximum, setMaximum] = useState(fee.maximum_fee ?? "");
  const [notes, setNotes] = useState(fee.notes);

  const exampleFee = (() => {
    const gross = 1000;
    const proportional = (gross * parseNumber(bps)) / 10000;
    let result = Math.max(parseNumber(fixed) + proportional, parseNumber(minimum));
    if (maximum !== "" && maximum !== null) result = Math.min(result, parseNumber(maximum));
    return result;
  })();

  async function persist() {
    await save("fees", {
      fee_schedule: {
        currency: "NOK",
        entered_by_user: entered,
        fixed_fee: fixed,
        rate_bps: bps,
        minimum_fee: minimum,
        maximum_fee: maximum === "" ? null : maximum,
        notes,
      },
    });
  }

  return (
    <Section
      id="fees"
      icon={<Coins />}
      eyebrow="Costs"
      title="Your broker fee schedule"
      description="The app ships no fee assumptions. Enter your announced schedule; the estimator and allocation engine will use it exactly."
      footer={
        <>
          <span className="text-[9px] text-muted-2">
            {entered ? "Schedule acknowledged by you" : "Fees currently treated as unconfirmed (zero in math)"}
          </span>
          <SaveButton saving={saving === "fees"} onClick={() => void persist()} label="Save fee schedule" />
        </>
      }
      aside={
        <Badge variant={entered ? "healthy" : "watch"} className="mt-1">
          {entered ? "Confirmed" : "Not confirmed"}
        </Badge>
      }
    >
      <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface/35 px-3.5 py-3">
        <div className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-watch" />
          <p className="text-[9.5px] leading-relaxed text-muted">
            Fee schedules can include monthly minimums and currency differences. Verify the
            official list for your account. The app cannot see your real execution prices.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[9px] text-muted-2">I entered this</span>
          <Switch checked={entered} onCheckedChange={setEntered} label="I entered this fee schedule" />
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Fixed fee" htmlFor="fee-fixed" hint="NOK per trade">
          <Input
            id="fee-fixed"
            type="number"
            min={0}
            step="1"
            value={fixed}
            onChange={(event) => setFixed(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Rate" htmlFor="fee-bps" hint="Basis points (100 bps = 1%)">
          <Input
            id="fee-bps"
            type="number"
            min={0}
            max={500}
            step="0.1"
            value={bps}
            onChange={(event) => setBps(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Minimum" htmlFor="fee-min" hint="NOK">
          <Input
            id="fee-min"
            type="number"
            min={0}
            step="1"
            value={minimum}
            onChange={(event) => setMinimum(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Maximum (optional)" htmlFor="fee-max" hint="NOK">
          <Input
            id="fee-max"
            type="number"
            min={0}
            step="1"
            value={maximum}
            onChange={(event) => setMaximum(event.target.value)}
            placeholder="No cap"
            className="numeric"
          />
        </Field>
      </div>
      <Field label="Notes" htmlFor="fee-notes" hint="Visible to you only">
        <Input
          id="fee-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="mt-3"
        />
      </Field>
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/40 px-3.5 py-2.5 text-[9.5px] text-muted">
        <Percent className="size-3.5 text-accent" />
        <span>
          Example: a <span className="font-medium text-foreground-soft">1 000 NOK</span> buy would
          cost{" "}
          <span className="numeric font-medium text-foreground-soft">
            {entered ? formatNOK(exampleFee, { decimals: 2 }) : "—"}
          </span>{" "}
          under this schedule.
        </span>
        <span className="text-muted-2">Estimates exclude spread and taxes.</span>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Tax
 * ------------------------------------------------------------------------- */

function TaxSection({
  tax,
  save,
  saving,
}: {
  tax: TaxSettings;
  save: SaveFn;
  saving: string | null;
}) {
  const [activeYear, setActiveYear] = useState(tax.active_year);
  const current = tax.parameters.find((item) => item.year === activeYear) ?? tax.parameters[0];
  const [rate, setRate] = useState(current ? pct(current.general_rate) : "22");
  const [factor, setFactor] = useState(current?.adjustment_factor ?? "1.72");
  const [shielding, setShielding] = useState(current ? pct(current.shielding_rate) : "3.4");
  const [withholding, setWithholding] = useState(current ? pct(current.withholding_rate_default) : "15");
  const [provisional, setProvisional] = useState(current?.provisional ?? false);
  const [notes, setNotes] = useState(current?.notes ?? "");

  function chooseYear(year: number) {
    const parameter = tax.parameters.find((item) => item.year === year);
    setActiveYear(year);
    if (parameter) {
      setRate(pct(parameter.general_rate));
      setFactor(parameter.adjustment_factor);
      setShielding(pct(parameter.shielding_rate));
      setWithholding(pct(parameter.withholding_rate_default));
      setProvisional(parameter.provisional);
      setNotes(parameter.notes);
    }
  }

  async function persist() {
    if (!current) return;
    const updated: TaxParameter = {
      ...current,
      general_rate: fractional(rate),
      adjustment_factor: factor,
      shielding_rate: fractional(shielding),
      withholding_rate_default: fractional(withholding),
      provisional,
      notes,
    };
    await save("tax", {
      tax: {
        ...tax,
        active_year: activeYear,
        parameters: tax.parameters.map((item) => (item.year === activeYear ? updated : item)),
      },
    });
  }

  if (!current) {
    return (
      <Section
        id="tax"
        icon={<FileCheck2 />}
        eyebrow="Tax"
        title="Tax parameters"
        description="No active tax year is configured."
      >
        <p className="text-[11px] text-muted">Add a tax parameter year through the API or reset settings.</p>
      </Section>
    );
  }

  const effective = (parseNumber(rate) * parseNumber(factor)).toFixed(2);

  return (
    <Section
      id="tax"
      icon={<FileCheck2 />}
      eyebrow="Informational estimate"
      title="Tax parameters, with sources and dates"
      description="These inputs drive estimates only. Verify against Skatteetaten and your own situation. This is not tax advice."
      footer={
        <>
          <span className="text-[9px] text-muted-2">
            Effective dividend tax estimate: <span className="numeric font-medium text-foreground-soft">{effective}%</span>
          </span>
          <SaveButton saving={saving === "tax"} onClick={() => void persist()} label="Save tax year" />
        </>
      }
      aside={
        <div className="flex items-center gap-1.5">
          <Select
            aria-label="Tax year"
            value={activeYear}
            onChange={(event) => chooseYear(Number(event.target.value))}
            className="h-8 w-[96px] rounded-full text-[10px]"
          >
            {tax.parameters.map((item) => (
              <option key={item.year} value={item.year}>
                {item.year}
              </option>
            ))}
          </Select>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/35 px-3.5 py-2.5 text-[9.5px] leading-relaxed text-muted">
        <LockKeyhole className="size-3.5 shrink-0 text-accent" />
        <span>
          Source: {current.source_label}. Retrieved {formatDate(current.retrieved_on)}.
        </span>
        <a
          href={current.source_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-accent hover:underline"
        >
          Open source <ArrowUpRight className="size-2.5" />
        </a>
        {current.provisional ? (
          <Badge variant="watch" className="px-1.5 py-0.5 text-[8px]">
            Provisional
          </Badge>
        ) : (
          <Badge variant="healthy" className="px-1.5 py-0.5 text-[8px]">
            Final rate
          </Badge>
        )}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="General capital gains rate" htmlFor="tax-rate" hint="Percent">
          <Input
            id="tax-rate"
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Adjustment factor" htmlFor="tax-factor" hint="Multiplier for dividend tax">
          <Input
            id="tax-factor"
            type="number"
            min={1}
            max={3}
            step="0.01"
            value={factor}
            onChange={(event) => setFactor(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Shielding rate" htmlFor="tax-shielding" hint="Percent of cost basis">
          <Input
            id="tax-shielding"
            type="number"
            min={0}
            max={20}
            step="0.1"
            value={shielding}
            onChange={(event) => setShielding(event.target.value)}
            className="numeric"
          />
        </Field>
        <Field label="Default foreign withholding" htmlFor="tax-withholding" hint="Percent">
          <Input
            id="tax-withholding"
            type="number"
            min={0}
            max={60}
            step="0.1"
            value={withholding}
            onChange={(event) => setWithholding(event.target.value)}
            className="numeric"
          />
        </Field>
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
        <Field label="Notes and provenance" htmlFor="tax-notes" hint="Why this parameter is provisional or edited">
          <Textarea
            id="tax-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-20"
          />
        </Field>
        <div className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-surface/40 px-3 py-2.5 sm:mt-6">
          <span className="text-[9.5px] text-muted">Provisional</span>
          <Switch checked={provisional} onCheckedChange={setProvisional} label="Tax parameter is provisional" />
        </div>
      </div>
      <p className="mt-2 text-[9px] leading-relaxed text-muted-2">
        Tax calculations are deliberately simplified and exclude wealth tax, fjord/fritak rules and
        personal deductions. Review with a tax professional when it matters.
      </p>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Benchmark & projections
 * ------------------------------------------------------------------------- */

function BenchmarkSection({
  benchmark,
  projections,
  save,
  saving,
}: {
  benchmark: Benchmark;
  projections: ProjectionSettings;
  save: SaveFn;
  saving: string | null;
}) {
  const [enabled, setEnabled] = useState(benchmark.enabled);
  const [ticker, setTicker] = useState(benchmark.ticker ?? "");
  const [name, setName] = useState(benchmark.name ?? "");
  const [horizon, setHorizon] = useState(String(projections.horizon_years));
  const [simulations, setSimulations] = useState(String(projections.simulations));
  const [low, setLow] = useState(pct(projections.low_dividend_growth));
  const [base, setBase] = useState(pct(projections.base_dividend_growth));
  const [high, setHigh] = useState(pct(projections.high_dividend_growth));

  async function persist() {
    await save("benchmark", {
      benchmark: {
        enabled,
        ticker: ticker.trim() || null,
        name: name.trim() || null,
        notes: benchmark.notes,
      },
      projections: {
        ...projections,
        horizon_years: Number(horizon),
        simulations: Number(simulations),
        low_dividend_growth: fractional(low),
        base_dividend_growth: fractional(base),
        high_dividend_growth: fractional(high),
      },
    });
  }

  return (
    <Section
      id="benchmark"
      icon={<Sparkles />}
      eyebrow="Scenarios"
      title="Benchmark and projection assumptions"
      description="The benchmark is a comparison, not a target. Projection growth scenarios are labelled assumptions, never forecasts."
      footer={
        <>
          <span className="text-[9px] text-muted-2">Monte Carlo results are seeded and reproducible.</span>
          <SaveButton saving={saving === "benchmark"} onClick={() => void persist()} label="Save scenarios" />
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="rounded-xl border border-border bg-surface/35 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[10.5px] font-medium text-foreground">Benchmark comparison</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Used in performance context and the outcome scorecard.
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} label="Enable benchmark" />
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Field label="Ticker" htmlFor="benchmark-ticker">
              <Input
                id="benchmark-ticker"
                value={ticker}
                onChange={(event) => setTicker(event.target.value.toUpperCase())}
                placeholder="SCHD"
                disabled={!enabled}
              />
            </Field>
            <Field label="Display name" htmlFor="benchmark-name">
              <Input
                id="benchmark-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Dividend ETF"
                disabled={!enabled}
              />
            </Field>
          </div>
          <p className="mt-2 text-[8.5px] leading-relaxed text-muted-2">
            A missing benchmark price makes the comparison honestly unavailable; it never invents
            one.
          </p>
        </div>
        <div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Horizon" htmlFor="projection-horizon" hint="Years, 1–30">
              <Input
                id="projection-horizon"
                type="number"
                min={1}
                max={30}
                value={horizon}
                onChange={(event) => setHorizon(event.target.value)}
                className="numeric"
              />
            </Field>
            <Field label="Simulations" htmlFor="projection-simulations" hint="500–20,000 paths">
              <Input
                id="projection-simulations"
                type="number"
                min={500}
                max={20000}
                step={500}
                value={simulations}
                onChange={(event) => setSimulations(event.target.value)}
                className="numeric"
              />
            </Field>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {[
              { label: "Low growth", value: low, set: setLow, id: "growth-low" },
              { label: "Base growth", value: base, set: setBase, id: "growth-base" },
              { label: "High growth", value: high, set: setHigh, id: "growth-high" },
            ].map((item) => (
              <Field key={item.id} label={item.label} htmlFor={item.id} hint="Percent per year">
                <div className="relative">
                  <Input
                    id={item.id}
                    type="number"
                    min={-50}
                    max={50}
                    step="0.1"
                    value={item.value}
                    onChange={(event) => item.set(event.target.value)}
                    className="numeric pr-8"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">%</span>
                </div>
              </Field>
            ))}
          </div>
          <p className="mt-2 text-[8.5px] leading-relaxed text-muted-2">
            All projection outputs are nominal NOK, pre-tax, and labelled scenario/not a forecast.
            The engine caps growth assumptions.
          </p>
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Providers
 * ------------------------------------------------------------------------- */

function ProvidersSection({
  providers,
  dataStatus,
  save,
  saving,
  onRefresh,
  refreshing,
}: {
  providers: ProviderSettings;
  dataStatus?: DataStatus;
  save: SaveFn;
  saving: string | null;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const [marketData, setMarketData] = useState<"yahoo" | "fake">(providers.market_data);
  const [fx, setFx] = useState<"norges_bank" | "fake">(providers.fx);
  const [autoRefresh, setAutoRefresh] = useState(providers.auto_refresh);
  const statuses: ProviderStatus[] = dataStatus?.providers ?? [];

  async function persist() {
    await save("providers", {
      providers: { market_data: marketData, fx, auto_refresh: autoRefresh },
    });
  }

  return (
    <Section
      id="providers"
      icon={<Database />}
      eyebrow="Data"
      title="Market data, FX and freshness"
      description="Data is fetched only from public providers. No Nordnet login, BankID, or authenticated page scraping is used."
      footer={
        <>
          <span className="text-[9px] text-muted-2">
            Latest price date: {dataStatus?.latest_price_date ? formatDate(dataStatus.latest_price_date) : "—"}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshing}>
              {refreshing ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
              Refresh now
            </Button>
            <SaveButton saving={saving === "providers"} onClick={() => void persist()} label="Save providers" />
          </div>
        </>
      }
      aside={
        dataStatus?.scheduler ? (
          <Badge variant={dataStatus.scheduler.running ? "healthy" : "neutral"}>
            <Clock3 /> Scheduler {dataStatus.scheduler.running ? "on" : "off"}
          </Badge>
        ) : null
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Market data" htmlFor="market-provider">
              <Select
                id="market-provider"
                value={marketData}
                onChange={(event) =>
                  setMarketData(event.target.value === "fake" ? "fake" : "yahoo")
                }
              >
                <option value="yahoo">Yahoo Finance (unofficial)</option>
                <option value="fake">Demo / offline fake</option>
              </Select>
            </Field>
            <Field label="FX rates" htmlFor="fx-provider">
              <Select
                id="fx-provider"
                value={fx}
                onChange={(event) =>
                  setFx(event.target.value === "fake" ? "fake" : "norges_bank")
                }
              >
                <option value="norges_bank">Norges Bank (official)</option>
                <option value="fake">Demo / offline fake</option>
              </Select>
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
            <div>
              <div className="text-[10px] font-medium text-foreground">Scheduled refresh</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Weekday refresh at the configured local time, when not in demo mode.
              </p>
            </div>
            <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} label="Automatic data refresh" />
          </div>
          {dataStatus?.scheduler ? (
            <div className="rounded-xl border border-border bg-surface/35 px-3 py-2.5">
              <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Next jobs</div>
              <div className="mt-1.5 space-y-1">
                {dataStatus.scheduler.jobs.length ? (
                  dataStatus.scheduler.jobs.map((job) => (
                    <div key={job.id} className="flex items-center justify-between gap-2 text-[9px]">
                      <span className="text-muted">{job.id.replaceAll("_", " ")}</span>
                      <span className="text-foreground-soft">
                        {job.next_run ? formatDateTime(job.next_run) : "—"}
                      </span>
                    </div>
                  ))
                ) : (
                  <span className="text-[9px] text-muted">No jobs scheduled.</span>
                )}
              </div>
            </div>
          ) : null}
          <p className="text-[8.5px] leading-relaxed text-muted-2">
            Yahoo Finance is unofficial and may throttle. EODHD free tier is documented in
            docs/DATA_SOURCES.md. Provider failures degrade to stale-data warnings, not invented
            prices.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface/35 p-3.5">
          <div className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-muted-2">
            Provider status
          </div>
          <div className="mt-2 space-y-2">
            {statuses.length ? (
              statuses.map((status) => (
                <div key={status.provider} className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium text-foreground">{status.provider}</span>
                    <Badge variant={status.last_error ? "watch" : "healthy"} className="px-1.5 py-0.5 text-[8px]">
                      {status.last_error ? "degraded" : "ok"}
                    </Badge>
                  </div>
                  <div className="mt-1 text-[8.5px] text-muted">
                    {status.last_success
                      ? `Last success ${formatDateTime(status.last_success)}`
                      : "No successful call yet"}
                    {status.calls ? ` · ${status.calls} calls` : ""}
                  </div>
                  {status.last_error ? (
                    <p className="mt-1 line-clamp-2 text-[8.5px] leading-relaxed text-watch">
                      {status.last_error}
                    </p>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="text-[9.5px] text-muted">No provider activity recorded yet.</p>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Assistant
 * ------------------------------------------------------------------------- */

function AssistantSection({
  assistant,
  meta,
  save,
  saving,
}: {
  assistant: AssistantSettings;
  meta?: Meta;
  save: SaveFn;
  saving: string | null;
}) {
  const [enabled, setEnabled] = useState(assistant.enabled);
  const [includeJournal, setIncludeJournal] = useState(assistant.include_journal_context);
  const [reminder, setReminder] = useState(assistant.monthly_review_reminder);
  const [threshold, setThreshold] = useState(String(assistant.auto_summarize_after_messages));

  const live = Boolean(meta?.llm_configured);
  const demo = Boolean(meta?.demo_assistant_available && !live);

  async function persist() {
    await save("assistant", {
      assistant: {
        enabled,
        include_journal_context: includeJournal,
        monthly_review_reminder: reminder,
        auto_summarize_after_messages: Number(threshold),
      },
    });
  }

  return (
    <Section
      id="assistant"
      icon={<Bot />}
      eyebrow="Optional AI"
      title="The grounded assistant"
      description="Tool-only facts, no broker access, no price targets. You can leave it disabled; the deterministic engine still works."
      footer={
        <>
          <span className="text-[9px] text-muted-2">
            API keys live in .env only and are never returned to this page.
          </span>
          <div className="flex gap-2">
            <Button asChild variant="secondary" size="sm">
              <Link href="/assistant">
                Open assistant <ChevronRight />
              </Link>
            </Button>
            <SaveButton saving={saving === "assistant"} onClick={() => void persist()} label="Save assistant" />
          </div>
        </>
      }
      aside={
        <Badge variant={enabled ? (live ? "accent" : demo ? "gold" : "watch") : "neutral"}>
          {enabled ? (live ? meta?.llm_model : demo ? "Demo coach" : "Not configured") : "Disabled"}
        </Badge>
      }
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
            <div>
              <div className="text-[10px] font-medium text-foreground">Assistant enabled</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Hides the page and side panel when off.
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} label="Enable assistant" />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
            <div>
              <div className="text-[10px] font-medium text-foreground">Include journal context</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Allow local full-text retrieval of your notes.
              </p>
            </div>
            <Switch checked={includeJournal} onCheckedChange={setIncludeJournal} label="Include journal context" />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
            <div>
              <div className="text-[10px] font-medium text-foreground">Monthly review reminder</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Surface the review prompt on the Assistant page.
              </p>
            </div>
            <Switch checked={reminder} onCheckedChange={setReminder} label="Monthly review reminder" />
          </div>
          <Field label="Summarise long conversations after" htmlFor="assistant-threshold" hint="Messages; 8–200">
            <Input
              id="assistant-threshold"
              type="number"
              min={8}
              max={200}
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              className="numeric"
            />
          </Field>
        </div>
        <div className="rounded-xl border border-border bg-surface/35 p-3.5">
          <div className="flex items-center gap-2 text-[10px] font-medium text-foreground">
            <KeyRound className="size-3.5 text-accent" /> Credential status
          </div>
          <div className="mt-2 space-y-2 text-[9px] leading-relaxed text-muted">
            <div className="flex items-center justify-between gap-2">
              <span>Anthropic API key</span>
              <Badge variant={live ? "healthy" : "neutral"} className="px-1.5 py-0.5 text-[8px]">
                {live ? "Configured in env" : "Not configured"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Model</span>
              <span className="font-mono text-foreground-soft">{live ? meta?.llm_model : "demo coach"}</span>
            </div>
            <div className="rounded-lg border border-border bg-card px-2.5 py-2 text-[8.5px]">
              Set <span className="font-mono">ANTHROPIC_API_KEY</span> in your local{" "}
              <span className="font-mono">.env</span>, then restart the API. The key is never
              stored in SQLite or sent to this browser.
            </div>
            {demo ? (
              <p className="text-[8.5px] text-muted-2">
                Demo coach uses deterministic templates from local tools. It is explicitly not a
                language model.
              </p>
            ) : null}
          </div>
          <div className="mt-3 border-t border-border pt-2.5 text-[8.5px] leading-relaxed text-muted-2">
            Outbound context is inspectable before and after each answer. No broker credentials,
            passwords, or BankID are ever read.
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Appearance
 * ------------------------------------------------------------------------- */

function AppearanceSection({
  settings,
  save,
  saving,
}: {
  settings: SettingsData;
  save: SaveFn;
  saving: string | null;
}) {
  const { theme, setTheme } = useTheme();
  const { hidden, setHidden } = usePrivacy();
  const [language] = useState(settings.language);
  const value = (theme ?? settings.theme) as "system" | "light" | "dark";

  function changeTheme(next: "system" | "light" | "dark") {
    setTheme(next);
    void save("appearance", { theme: next });
  }

  function changeHidden(next: boolean) {
    setHidden(next);
    void save("appearance", { hide_amounts: next });
  }

  return (
    <Section
      id="appearance"
      icon={<SunMoon />}
      eyebrow="Interface"
      title="A quieter reading environment"
      description="Amounts stay local and can be hidden for screenshots. The interface is English with Norwegian number and date formatting."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Label>Theme</Label>
          <Segmented<"system" | "light" | "dark">
            value={value}
            onChange={changeTheme}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
          <p className="mt-1.5 text-[9px] leading-relaxed text-muted-2">
            Dark mode uses the same warm-neutral palette. Your choice is stored locally.
          </p>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/40 px-3 py-2.5">
          <div className="flex items-start gap-2">
            <Eye className="mt-0.5 size-3.5 text-accent" />
            <div>
              <div className="text-[10px] font-medium text-foreground">Hide monetary amounts</div>
              <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                Replaces figures with dots across the app. Also available in the top bar.
              </p>
            </div>
          </div>
          <Switch checked={hidden} onCheckedChange={changeHidden} label="Hide amounts" />
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface/35 px-3 py-2.5">
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Language</div>
          <div className="mt-1 text-[11px] font-medium text-foreground">
            {language === "nb" ? "Norsk (prepared)" : "English"}
          </div>
          <p className="mt-0.5 text-[9px] text-muted">
            Copy remains English in this build; all money and dates use nb-NO.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface/35 px-3 py-2.5">
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Base currency</div>
          <div className="mt-1 text-[11px] font-medium text-foreground">{settings.base_currency}</div>
          <p className="mt-0.5 text-[9px] text-muted">
            The ledger and all estimates are in NOK. FX is a sourced conversion, never a guess.
          </p>
        </div>
      </div>
      {saving === "appearance" ? (
        <p className="mt-2 inline-flex items-center gap-1 text-[9px] text-muted">
          <LoaderCircle className="size-3 animate-spin" /> Saving preference…
        </p>
      ) : null}
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Backups
 * ------------------------------------------------------------------------- */

function BackupsSection({
  backups,
  onCreate,
  onRestore,
  creating,
  restoring,
  onRefresh,
}: {
  backups: BackupFile[];
  onCreate: () => void;
  onRestore: (filename: string) => Promise<void>;
  creating: boolean;
  restoring: boolean;
  onRefresh: () => void;
}) {
  const [selected, setSelected] = useState<BackupFile | null>(null);

  return (
    <Section
      id="backups"
      icon={<HardDriveDownload />}
      eyebrow="Your data"
      title="Local backups and restore"
      description="Backups are complete SQLite copies in the private data directory. They are not encrypted; protect the disk."
      aside={
        <Button variant="secondary" size="sm" onClick={onCreate} disabled={creating}>
          {creating ? <LoaderCircle className="animate-spin" /> : <Download />}
          Back up now
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-watch/20 bg-watch-soft/40 px-3.5 py-2.5 text-[9px] leading-relaxed text-watch">
        <CircleAlert className="size-3.5 shrink-0" />
        Restore replaces the current local database. A safety copy is made first, but prefer a
        backup you have verified.
      </div>
      <div className="mt-3">
        {backups.length ? (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {backups.slice(0, 8).map((backup) => (
              <div key={backup.filename} className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface text-muted">
                  <Database className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[9.5px] text-foreground-soft">
                    {backup.filename}
                  </div>
                  <div className="mt-0.5 text-[8.5px] text-muted-2">
                    {formatDateTime(backup.modified_at)} · {(backup.size_bytes / 1024 / 1024).toFixed(1)} MB ·{" "}
                    {backup.kind}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[9px]"
                  onClick={() => setSelected(backup)}
                  disabled={restoring}
                >
                  <RotateCcw /> Restore
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-surface/30 px-4 py-8 text-center">
            <Download className="mx-auto size-5 text-muted-2" />
            <p className="mt-2 text-[10.5px] font-medium text-foreground-soft">No backups yet</p>
            <p className="mt-1 text-[9px] text-muted">Create one before a large import or rule change.</p>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onRefresh}
        className="focus-ring mt-2 inline-flex items-center gap-1 rounded-full px-1 py-1 text-[9px] text-muted-2 hover:text-foreground"
      >
        <RefreshCw className="size-2.5" /> Refresh list
      </button>

      <Dialog open={selected !== null} onOpenChange={(open) => (!open ? setSelected(null) : null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>Restore this backup?</DialogTitle>
          <DialogDescription>
            The app will replace the current database with{" "}
            <span className="font-mono text-[10px] text-foreground">{selected?.filename}</span>. A
            safety copy is created automatically. Reload after restore.
          </DialogDescription>
          <div className="mt-4 rounded-xl border border-danger/20 bg-danger-soft/50 px-3 py-2 text-[10px] leading-relaxed text-danger">
            This discards changes made after the backup. In demo mode it can replace the seeded
            portfolio too.
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={restoring}
              onClick={() => {
                if (selected) {
                  void onRestore(selected.filename).finally(() => setSelected(null));
                }
              }}
            >
              {restoring ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}
              Restore database
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

/* ---------------------------------------------------------------------------
 * Workspace
 * ------------------------------------------------------------------------- */

function SettingsWorkspace({
  initial,
  accounts,
  meta,
  dataStatus,
  backups,
  refreshData,
  refreshBackups,
  backupsLoading,
}: {
  initial: SettingsData;
  accounts: Account[];
  meta?: Meta;
  dataStatus?: DataStatus;
  backups: BackupFile[];
  refreshData: () => Promise<void>;
  refreshBackups: () => void;
  backupsLoading: boolean;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function save(key: string, patch: Record<string, unknown>): Promise<boolean> {
    setSaving(key);
    try {
      const updated = (await api.patchSettings(patch)) as SettingsData;
      setSettings(updated);
      queryClient.setQueryData(["settings"], updated);
      void queryClient.invalidateQueries({ queryKey: ["meta"] });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["dividends"] });
      toast.success("Settings saved");
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setSaving(null);
    }
  }

  async function makeBackup() {
    setBackupBusy(true);
    try {
      const backup = await api.createBackup();
      toast.success("Local backup created", { description: backup.filename });
      refreshBackups();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBackupBusy(false);
    }
  }

  async function restore(filename: string) {
    setRestoring(true);
    try {
      const result = await api.restoreBackup(filename);
      toast.success("Database restored", { description: result.message });
      window.setTimeout(() => {
        queryClient.clear();
        router.push("/");
      }, 1200);
    } catch (error) {
      toast.error(errorMessage(error));
      setRestoring(false);
    }
  }

  async function refreshProviderData() {
    setRefreshing(true);
    try {
      const result = await api.refreshData();
      toast.success("Refresh finished", {
        description: `${result.prices} prices · ${result.dividends} dividends · ${result.health_scores} health scores`,
      });
      await refreshData();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setRefreshing(false);
    }
  }

  const feeDone = settings.fee_schedule.entered_by_user;
  const benchmarkDone = settings.benchmark.enabled && Boolean(settings.benchmark.ticker);
  const setupSteps = [
    { label: "Account & budget", done: Boolean(settings.active_account_id) && parseNumber(settings.monthly_budget) > 0 },
    { label: "Fee schedule", done: feeDone },
    { label: "Benchmark", done: benchmarkDone },
    { label: "Portfolio account", done: accounts.length > 0 },
  ];
  const remaining = setupSteps.filter((step) => !step.done).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <Settings2 className="size-3" /> Local configuration
          </span>
        }
        title="Make the rules explicit."
        description="Budget, fees, guardrails, tax sources and assistant boundaries in one place. Settings apply locally and are never sent to a broker."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href="/assistant?context=settings">
                <Bot /> Ask about these rules
              </Link>
            </Button>
            <Button onClick={() => void makeBackup()} disabled={backupBusy}>
              {backupBusy ? <LoaderCircle className="animate-spin" /> : <Download />}
              Backup now
            </Button>
          </>
        }
      />

      {remaining > 0 ? (
        <div className="rounded-card border border-watch/20 bg-watch-soft/40 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <CircleAlert className="size-4 shrink-0 text-watch" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-foreground">
                {remaining} setup input{remaining === 1 ? "" : "s"} still need a deliberate choice
              </p>
              <p className="mt-0.5 text-[9.5px] text-muted">
                {setupSteps
                  .filter((step) => !step.done)
                  .map((step) => step.label)
                  .join(" · ")}
              </p>
            </div>
            {!feeDone ? (
              <Button asChild variant="secondary" size="sm">
                <a href="#fees">Review fees</a>
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="rounded-card border border-healthy/20 bg-healthy-soft/40 px-4 py-3">
          <div className="flex items-center gap-2 text-[10.5px] text-healthy">
            <BadgeCheck className="size-4" /> Core setup is explicitly configured. You can still
            change any rule below.
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[218px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav
            aria-label="Settings sections"
            className="sticky top-24 rounded-card border border-border bg-card/70 p-2 shadow-soft backdrop-blur-sm"
          >
            {NAV.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="focus-ring flex items-center gap-2 rounded-xl px-2.5 py-2 text-[10.5px] font-medium text-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
                >
                  <Icon className="size-3.5 text-muted-2" />
                  {item.label}
                </a>
              );
            })}
            <div className="mt-2 border-t border-border px-2.5 pb-1 pt-2 text-[8.5px] leading-relaxed text-muted-2">
              The API binds to 127.0.0.1 by default. Do not expose it without a password and TLS.
            </div>
          </nav>
        </aside>

        <div className="min-w-0 space-y-4">
          <AccountBudgetSection
            settings={settings}
            accounts={accounts}
            meta={meta}
            save={save}
            saving={saving}
          />
          <GuardrailsSection
            constraints={settings.constraints}
            save={save}
            saving={saving}
          />
          <FeesSection fee={settings.fee_schedule} save={save} saving={saving} />
          <TaxSection tax={settings.tax} save={save} saving={saving} />
          <BenchmarkSection
            benchmark={settings.benchmark}
            projections={settings.projections}
            save={save}
            saving={saving}
          />
          <ProvidersSection
            providers={settings.providers}
            dataStatus={dataStatus}
            save={save}
            saving={saving}
            onRefresh={() => void refreshProviderData()}
            refreshing={refreshing}
          />
          <AssistantSection
            assistant={settings.assistant}
            meta={meta}
            save={save}
            saving={saving}
          />
          <AppearanceSection settings={settings} save={save} saving={saving} />
          <BackupsSection
            backups={backups}
            onCreate={() => void makeBackup()}
            onRestore={restore}
            creating={backupBusy}
            restoring={restoring}
            onRefresh={refreshBackups}
          />
          {backupsLoading ? (
            <p className="text-[9px] text-muted-2">Refreshing backup list…</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: api.settings, staleTime: 30_000 });
  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: api.accounts, staleTime: 30_000 });
  const metaQuery = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: 30_000 });
  const dataStatusQuery = useQuery({
    queryKey: ["data", "status"],
    queryFn: api.dataStatusTyped,
    staleTime: 15_000,
  });
  const backupsQuery = useQuery({
    queryKey: ["backups"],
    queryFn: api.backups,
    staleTime: 15_000,
  });
  const queryClient = useQueryClient();

  if (
    settingsQuery.isPending ||
    accountsQuery.isPending ||
    metaQuery.isPending
  ) {
    return <SettingsSkeleton />;
  }
  if (settingsQuery.isError || accountsQuery.isError || metaQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Settings" title="Make the rules explicit." description="Settings could not be loaded." />
        <ErrorState
          error={settingsQuery.error ?? accountsQuery.error ?? metaQuery.error}
          onRetry={() => {
            void settingsQuery.refetch();
            void accountsQuery.refetch();
            void metaQuery.refetch();
          }}
        />
      </div>
    );
  }

  return (
    <SettingsWorkspace
      initial={settingsQuery.data as SettingsData}
      accounts={accountsQuery.data}
      meta={metaQuery.data}
      dataStatus={dataStatusQuery.data}
      backups={backupsQuery.data ?? []}
      refreshData={async () => {
        await dataStatusQuery.refetch();
        await settingsQuery.refetch();
      }}
      refreshBackups={() => {
        void queryClient.invalidateQueries({ queryKey: ["backups"] });
      }}
      backupsLoading={backupsQuery.isFetching}
    />
  );
}
