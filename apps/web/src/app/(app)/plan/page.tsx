"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Check,
  ChevronDown,
  CircleAlert,
  Compass,
  Info,
  LoaderCircle,
  MessageCircle,
  PencilLine,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Split,
  Sprout,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FadeIn } from "@/components/common/fade-in";
import { ErrorState } from "@/components/common/error-state";
import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { usePortfolioSummary, useSettings } from "@/hooks/use-app-data";
import { api, errorMessage } from "@/lib/api";
import type { PlanAction, Suggestion } from "@/lib/api";
import {
  actionLabel,
  cn,
  formatDate,
  formatDateTime,
  formatPercent,
  parseNumber,
} from "@/lib/utils";

const actionIcon = {
  ADD: Plus,
  OPEN: Sprout,
  SPLIT: Split,
  HOLD_CASH: Wallet,
  BUY_CORE: Banknote,
};

const ruleKindStyle = {
  hard_constraint: { icon: ShieldCheck, label: "Hard rule", className: "text-accent" },
  preference: { icon: Compass, label: "Preference", className: "text-muted" },
  note: { icon: Info, label: "Note", className: "text-muted-2" },
  exclusion: { icon: X, label: "Excluded", className: "text-muted-2" },
};

function PlanSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-9 w-80 max-w-full" />
        <Skeleton className="mt-3 h-3 w-[30rem] max-w-full" />
      </div>
      <Skeleton className="h-[92px] rounded-card" />
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[560px] rounded-card xl:col-span-8" />
        <div className="space-y-4 xl:col-span-4">
          <Skeleton className="h-[260px] rounded-card" />
          <Skeleton className="h-[260px] rounded-card" />
        </div>
      </div>
    </div>
  );
}

function BeforeAfter({
  label,
  before,
  after,
  kind,
}: {
  label: string;
  before: string;
  after: string;
  kind: "money" | "percent" | "number";
}) {
  const beforeNumber = parseNumber(before);
  const afterNumber = parseNumber(after);
  const delta = afterNumber - beforeNumber;
  const positive = delta >= 0;
  return (
    <div className="rounded-2xl border border-border bg-surface/55 px-3.5 py-3">
      <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
        {label}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="numeric text-[14px] font-medium text-muted">
          {kind === "money" ? (
            <Money value={before} decimals={0} />
          ) : kind === "percent" ? (
            <Percent value={before} />
          ) : (
            before
          )}
        </span>
        <ArrowRight className="size-3 text-muted-2" />
        <span className="numeric text-[14px] font-semibold text-foreground">
          {kind === "money" ? (
            <Money value={after} decimals={0} />
          ) : kind === "percent" ? (
            <Percent value={after} />
          ) : (
            after
          )}
        </span>
      </div>
      {Math.abs(delta) > 0.00001 ? (
        <div
          className={cn(
            "mt-1.5 inline-flex items-center gap-1 text-[9.5px]",
            positive ? "text-healthy" : "text-danger",
          )}
        >
          {positive ? <ArrowUpRight className="size-2.5" /> : <ArrowDownRight className="size-2.5" />}
          {kind === "money" ? (
            <Money value={delta} decimals={0} signed />
          ) : kind === "percent" ? (
            <Percent value={delta} decimals={2} signed />
          ) : (
            `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`
          )}
        </div>
      ) : (
        <div className="mt-1.5 text-[9.5px] text-muted-2">No change</div>
      )}
    </div>
  );
}

function AlternativeCard({
  action,
  rank,
}: {
  action: PlanAction;
  rank: number;
}) {
  const Icon = actionIcon[action.action as keyof typeof actionIcon] ?? Wallet;
  return (
    <div className="rounded-2xl border border-border bg-surface/35 p-3.5">
      <div className="flex items-start gap-3">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted">
          <Icon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
              #{rank} alternative
            </span>
            <span className="text-[9px] text-muted-2">·</span>
            <span className="text-[9px] uppercase tracking-[0.08em] text-muted">
              {actionLabel(action.action)}
            </span>
          </div>
          <p className="mt-1 text-[12px] font-medium leading-snug text-foreground">{action.title}</p>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">{action.summary}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] text-muted-2">
            {action.gross_nok ? (
              <span>
                Invest <Money value={action.gross_nok} decimals={0} className="text-muted" />
              </span>
            ) : null}
            {parseNumber(action.fee_drag) > 0 ? (
              <span>Fee drag <Percent value={action.fee_drag} decimals={2} /></span>
            ) : (
              <span>No fee</span>
            )}
            <span>
              Objective gain{" "}
              <span className="numeric text-muted">
                {action.score_breakdown.objective_gain ?? action.score} pts
              </span>
            </span>
          </div>
        </div>
        <span
          className={cn(
            "numeric shrink-0 rounded-full border px-2 py-1 text-[9.5px] font-semibold",
            parseNumber(action.score) > 0
              ? "border-accent/15 bg-accent-soft text-accent"
              : "border-border bg-card text-muted",
          )}
        >
          {parseNumber(action.score) > 0 ? "+" : ""}
          {parseNumber(action.score).toFixed(2)}
        </span>
      </div>
    </div>
  );
}

function FollowUpDialog({
  open,
  onOpenChange,
  onSave,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (notes: string) => void;
  pending: boolean;
}) {
  const [notes, setNotes] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>What did you do instead?</DialogTitle>
        <DialogDescription>
          A short note keeps this decision useful later. It stays in your local journal and helps
          the assistant understand what actually happened.
        </DialogDescription>
        <Textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="mt-4 min-h-28"
          placeholder="e.g. I waited for next month to reduce fee drag."
          autoFocus
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={pending || !notes.trim()} onClick={() => onSave(notes.trim())}>
            <Check /> Save response
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function PlanPage() {
  const summaryQuery = usePortfolioSummary();
  const settingsQuery = useSettings();
  const queryClient = useQueryClient();

  const [draftBudget, setDraftBudget] = useState("");
  const [draftCash, setDraftCash] = useState("0");
  const [applied, setApplied] = useState<{ budget?: number; cash: number }>({
    cash: 0,
  });
  const initialized = useRef(false);
  const [logOpen, setLogOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState("");

  const planQuery = useQuery({
    queryKey: ["plan", applied.budget ?? "default", applied.cash],
    queryFn: () =>
      api.generatePlan({
        ...(applied.budget ? { budget_nok: String(applied.budget) } : {}),
        cash_nok: String(applied.cash),
      }),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });

  useEffect(() => {
    if (planQuery.data && !initialized.current) {
      initialized.current = true;
      setDraftBudget(planQuery.data.budget_nok);
      setDraftCash(planQuery.data.cash_nok ?? "0");
    }
  }, [planQuery.data]);

  const mark = useMutation({
    mutationFn: ({
      id,
      status,
      note,
    }: {
      id: number;
      status: "YES" | "NO" | "PARTIAL";
      note?: string;
    }) => api.setFollowed(id, status, note),
    onSuccess: (suggestion) => {
      toast.success("Decision logged", {
        description:
          suggestion.followed === "YES"
            ? "Marked as followed."
            : suggestion.followed === "NO"
              ? "Marked as skipped."
              : "Saved as something else.",
      });
      setNotesOpen(false);
      setLogOpen(false);
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["plan", "history"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (planQuery.isPending && !planQuery.data) return <PlanSkeleton />;

  if (planQuery.isError && !planQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="This month"
          title="The plan could not be built."
          description="The local API did not return a recommendation. Nothing has been changed."
        />
        <ErrorState error={planQuery.error} onRetry={() => void planQuery.refetch()} />
      </div>
    );
  }

  const plan = planQuery.data as Suggestion;
  const recommendation = plan.recommended;
  const Icon = actionIcon[recommendation.action as keyof typeof actionIcon] ?? Wallet;
  const availableCash = summaryQuery.data?.cash_nok ?? "0";
  const budgetNumber = parseNumber(plan.budget_nok);
  const deployed = parseNumber(recommendation.gross_nok);
  const followed = plan.followed;
  const settings = settingsQuery.data;

  const submitBudgets = (event: React.FormEvent) => {
    event.preventDefault();
    const budget = Number(draftBudget);
    const cash = Number(draftCash || 0);
    if (!Number.isFinite(budget) || budget <= 0) {
      toast.error("Enter a monthly budget above zero.");
      return;
    }
    if (!Number.isFinite(cash) || cash < 0) {
      toast.error("Cash to deploy cannot be negative.");
      return;
    }
    setApplied({ budget, cash });
  };

  const savePartial = (note: string) => {
    mark.mutate({ id: plan.id, status: "PARTIAL", note });
  };

  return (
    <div>
      <PageHeader
        eyebrow="This month"
        title="One decision, made calmly."
        description="A deterministic suggestion from your own rules. Same inputs, same answer — no market prediction and no order."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href={`/assistant?context=plan&suggestion=${plan.id}`}>
                <MessageCircle /> Ask about this plan
              </Link>
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => void planQuery.refetch()}
              disabled={planQuery.isFetching}
              aria-label="Recalculate plan"
            >
              <RefreshCw className={cn("size-4", planQuery.isFetching && "animate-spin")} />
            </Button>
          </>
        }
      />

      <form
        onSubmit={submitBudgets}
        className="mt-6 flex flex-col gap-3 rounded-card border border-border bg-card p-4 shadow-soft sm:p-5 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div>
            <label htmlFor="budget" className="mb-1 block text-[10px] font-medium text-muted">
              Monthly budget
            </label>
            <div className="relative">
              <Input
                id="budget"
                type="number"
                min="1"
                step="1"
                value={draftBudget}
                onChange={(event) => setDraftBudget(event.target.value)}
                className="numeric h-9 w-40 pr-12 text-[13px] font-medium"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                NOK
              </span>
            </div>
          </div>
          <div>
            <label htmlFor="cash" className="mb-1 block text-[10px] font-medium text-muted">
              Extra cash to deploy
            </label>
            <div className="relative">
              <Input
                id="cash"
                type="number"
                min="0"
                step="1"
                value={draftCash}
                onChange={(event) => setDraftCash(event.target.value)}
                className="numeric h-9 w-40 pr-12 text-[13px] font-medium"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-2">
                NOK
              </span>
            </div>
            <p className="mt-1 text-[9.5px] text-muted-2">
              Available cash <Money value={availableCash} decimals={0} />
            </p>
          </div>
          <Button type="submit" className="mb-5 sm:mb-0">
            {planQuery.isFetching ? <LoaderCircle className="animate-spin" /> : <Scale />}
            Update plan
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-healthy" />
            Deterministic engine
          </span>
          <span className="text-border-strong">|</span>
          <span>As of {formatDate(plan.as_of)}</span>
          {!plan.fee_schedule_configured ? (
            <Link href="/settings#fees" className="font-medium text-watch hover:underline">
              Fee schedule not set
            </Link>
          ) : null}
        </div>
      </form>

      <div className="mt-3 grid items-start gap-3 xl:grid-cols-12 xl:gap-4">
        <div className="space-y-3 xl:col-span-8 xl:space-y-4">
          <FadeIn>
            <section className="relative overflow-hidden rounded-card border border-border bg-card shadow-soft">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-accent-soft/75 to-transparent" />
              <div className="pointer-events-none absolute right-0 top-0 size-64 -translate-y-1/3 translate-x-1/4 rounded-full border border-accent/[0.07]" />
              <div className="relative p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="accent" className="gap-1">
                      <Sparkles className="size-2.5" /> Recommended
                    </Badge>
                    <span className="text-[10px] text-muted">
                      Suggestion #{plan.id} · {formatDateTime(plan.created_at)}
                    </span>
                  </div>
                  <Badge variant="outline">{actionLabel(recommendation.action)}</Badge>
                </div>

                <div className="mt-5 flex items-start gap-4">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-accent/15 bg-card text-accent shadow-sm">
                    <Icon className="size-5" strokeWidth={1.8} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[25px] font-semibold leading-[1.15] tracking-[-0.04em] text-foreground sm:text-[28px]">
                      {recommendation.title}
                    </h2>
                    <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-muted">
                      {recommendation.summary}
                    </p>
                  </div>
                </div>

                {recommendation.allocations.length ? (
                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    {recommendation.allocations.map((allocation) => (
                      <div
                        key={allocation.ticker}
                        className="rounded-2xl border border-border bg-surface/55 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-[14px] font-semibold tracking-[-0.015em] text-foreground">
                                {allocation.ticker}
                              </span>
                              <HealthBadge status={allocation.health_status} compact />
                            </div>
                            <p className="mt-1 text-[10.5px] text-muted">{allocation.name}</p>
                          </div>
                          <Badge variant="outline">{allocation.kind.toLowerCase()}</Badge>
                        </div>
                        <div className="mt-4 grid grid-cols-3 divide-x divide-border border-t border-border pt-3">
                          <div>
                            <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">
                              Shares
                            </div>
                            <div className="numeric mt-1 text-[13px] font-medium text-foreground">
                              {allocation.shares}
                            </div>
                          </div>
                          <div className="pl-3">
                            <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">
                              Price
                            </div>
                            <div className="mt-1 text-[13px] font-medium text-foreground">
                              <Money value={allocation.price_nok} decimals={2} />
                            </div>
                          </div>
                          <div className="pl-3">
                            <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">
                              Total
                            </div>
                            <div className="mt-1 text-[13px] font-medium text-foreground">
                              <Money value={allocation.total_nok} decimals={2} />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-6 rounded-2xl border border-border bg-surface/55 p-4">
                    <div className="flex items-center gap-2 text-[12px] text-foreground-soft">
                      <Wallet className="size-4 text-muted" />
                      The full budget remains uninvested this month. That is a valid outcome.
                    </div>
                  </div>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-[10px] text-muted">
                  <span>
                    Budget deployed{" "}
                    <span className="font-medium text-foreground-soft">
                      <Money value={deployed} decimals={0} /> / <Money value={budgetNumber} decimals={0} />
                    </span>
                  </span>
                  <span>
                    Fees <Money value={recommendation.fees_nok} decimals={2} /> ·{" "}
                    <Percent value={recommendation.fee_drag} decimals={2} /> drag
                  </span>
                  <span>
                    Cash left <Money value={recommendation.leftover_nok} decimals={2} />
                  </span>
                </div>
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.06}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    If you follow it
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Portfolio composition before and after this specific trade
                  </p>
                </div>
                <Tooltip content="Objective = 35% diversification + 25% quality + 25% income + 15% constraint headroom. Score subtracts fee-drag points and a split complexity penalty.">
                  <Badge variant="outline">Objective model</Badge>
                </Tooltip>
              </div>
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <BeforeAfter
                  label="Income run-rate"
                  before={String(recommendation.before.income_nok ?? "")}
                  after={String(recommendation.after.income_nok ?? "")}
                  kind="money"
                />
                <BeforeAfter
                  label="Largest position"
                  before={String(recommendation.before.largest_weight ?? "")}
                  after={String(recommendation.after.largest_weight ?? "")}
                  kind="percent"
                />
                <BeforeAfter
                  label="Portfolio quality"
                  before={String(recommendation.before.quality ?? "")}
                  after={String(recommendation.after.quality ?? "")}
                  kind="percent"
                />
                <BeforeAfter
                  label="Constraint headroom"
                  before={String(recommendation.before.headroom ?? "")}
                  after={String(recommendation.after.headroom ?? "")}
                  kind="percent"
                />
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5 text-[10px] text-muted">
                <span>
                  Objective{" "}
                  <span className="numeric font-medium text-foreground-soft">
                    {recommendation.objective_before} → {recommendation.objective_after}
                  </span>
                </span>
                <span>
                  Gain{" "}
                  <span className="numeric font-medium text-healthy">
                    {recommendation.score_breakdown.objective_gain ?? "0"} pts
                  </span>{" "}
                  − fee drag{" "}
                  <span className="numeric">
                    {recommendation.score_breakdown.fee_drag_points ?? "0"} pts
                  </span>{" "}
                  − complexity{" "}
                  <span className="numeric">
                    {recommendation.score_breakdown.complexity_points ?? "0"} pts
                  </span>
                </span>
                <span>
                  {String(recommendation.before.holdings_count ?? 0)} →{" "}
                  {String(recommendation.after.holdings_count ?? 0)} holdings toward{" "}
                  {settings?.constraints?.min_holdings ?? 8}
                </span>
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.1}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    Ranked alternatives
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Every eligible action was scored on the same model
                  </p>
                </div>
                <Badge variant="outline">{plan.alternatives.length + 1} actions</Badge>
              </div>
              <div className="mt-4 space-y-2">
                {plan.alternatives.slice(0, 4).map((action, index) => (
                  <AlternativeCard key={`${action.action}-${index}`} action={action} rank={index + 1} />
                ))}
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.14}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    Why this one
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Rules, constraints and candidates that shaped the answer
                  </p>
                </div>
              </div>
              <div className="mt-4 space-y-2">
                {recommendation.rules_fired.map((rule) => {
                  const config =
                    ruleKindStyle[rule.kind as keyof typeof ruleKindStyle] ?? ruleKindStyle.note;
                  const RuleIcon = config.icon;
                  return (
                    <div key={rule.code} className="flex items-start gap-2.5">
                      <RuleIcon className={cn("mt-0.5 size-3.5 shrink-0", config.className)} />
                      <div className="min-w-0">
                        <span className="mr-1.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                          {config.label}
                        </span>
                        <span className="text-[11px] leading-relaxed text-foreground-soft">
                          {rule.message}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {plan.excluded.length ? (
                <details className="group mt-5 border-t border-border pt-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[10.5px] font-medium text-muted">
                    {plan.excluded.length} candidate(s) excluded — see why
                    <ChevronDown className="size-3 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-3 space-y-2">
                    {plan.excluded.map((excluded) => (
                      <div
                        key={excluded.ticker}
                        className="rounded-xl border border-border bg-surface/45 px-3 py-2 text-[10px]"
                      >
                        <span className="font-medium text-foreground-soft">{excluded.ticker}</span>
                        <span className="ml-1.5 text-muted-2">{excluded.name}</span>
                        <p className="mt-0.5 text-muted">{excluded.reasons.join(" · ")}</p>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
              {plan.notes.length ? (
                <div className="mt-4 border-t border-border pt-3">
                  {plan.notes.map((note) => (
                    <p key={note} className="text-[10px] leading-relaxed text-muted-2">
                      {note}
                    </p>
                  ))}
                </div>
              ) : null}
            </section>
          </FadeIn>
        </div>

        <aside className="space-y-3 xl:sticky xl:top-[85px] xl:col-span-4 xl:space-y-4">
          <FadeIn delay={0.04}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    What did you do?
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Close the loop for your own history
                  </p>
                </div>
                <Sparkles className="size-4 text-muted-2" />
              </div>

              {followed === "UNKNOWN" ? (
                <div className="mt-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => mark.mutate({ id: plan.id, status: "YES" })}
                    disabled={mark.isPending}
                    className="focus-ring flex w-full items-center gap-3 rounded-xl border border-accent/20 bg-accent-soft/60 px-3.5 py-3 text-left transition-colors hover:border-accent/35 disabled:opacity-50"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Check className="size-3.5" />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[12px] font-medium text-foreground">
                        I followed this plan
                      </span>
                      <span className="mt-0.5 block text-[9.5px] text-muted">
                        Logs a “followed” decision
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => mark.mutate({ id: plan.id, status: "NO" })}
                    disabled={mark.isPending}
                    className="focus-ring flex w-full items-center gap-3 rounded-xl border border-border px-3.5 py-3 text-left transition-colors hover:bg-surface disabled:opacity-50"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-surface text-muted">
                      <X className="size-3.5" />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[12px] font-medium text-foreground">
                        I skipped it
                      </span>
                      <span className="mt-0.5 block text-[9.5px] text-muted">
                        No trade this month
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotesOpen(true)}
                    disabled={mark.isPending}
                    className="focus-ring flex w-full items-center gap-3 rounded-xl border border-border px-3.5 py-3 text-left transition-colors hover:bg-surface disabled:opacity-50"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-surface text-muted">
                      <PencilLine className="size-3.5" />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[12px] font-medium text-foreground">
                        I did something else
                      </span>
                      <span className="mt-0.5 block text-[9.5px] text-muted">
                        Add a note to the decision log
                      </span>
                    </span>
                  </button>
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-border bg-surface/50 p-4">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        followed === "YES" ? "healthy" : followed === "NO" ? "neutral" : "watch"
                      }
                    >
                      {followed === "YES"
                        ? "Followed"
                        : followed === "NO"
                          ? "Skipped"
                          : "Something else"}
                    </Badge>
                    {plan.followed_at ? (
                      <span className="text-[9.5px] text-muted-2">
                        {formatDateTime(plan.followed_at)}
                      </span>
                    ) : null}
                  </div>
                  {plan.followed_notes ? (
                    <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
                      “{plan.followed_notes}”
                    </p>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2 px-0 text-accent"
                    onClick={() => setLogOpen(true)}
                  >
                    Update response
                  </Button>
                </div>
              )}

              <div className="mt-4 border-t border-border pt-3">
                <Link
                  href={`/assistant?context=plan&suggestion=${plan.id}`}
                  className="focus-ring flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-[11px] transition-colors hover:border-accent/25"
                >
                  <span className="flex items-center gap-2 font-medium text-foreground-soft">
                    <MessageCircle className="size-3.5 text-accent" />
                    Ask why this is the plan
                  </span>
                  <ArrowRight className="size-3 text-muted-2" />
                </Link>
              </div>
              <p className="mt-3 text-[9px] leading-relaxed text-muted-2">
                This logs a private decision. It never places an order or contacts your broker.
              </p>
            </section>
          </FadeIn>

          <FadeIn delay={0.08}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    What would change it
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">Counterfactuals, not predictions</p>
                </div>
                <CircleAlert className="size-4 text-muted-2" />
              </div>
              <div className="mt-3 space-y-2.5">
                {recommendation.what_would_change.map((item) => (
                  <div key={item} className="flex items-start gap-2 text-[10.5px] leading-relaxed text-muted">
                    <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-2" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2 border-t border-border pt-3">
                <ConstraintLine label="Max stock" value={formatPercent(settings?.constraints?.max_stock_weight ?? "0.35", { decimals: 0 })} />
                <ConstraintLine label="Max sector" value={formatPercent(settings?.constraints?.max_sector_weight ?? "0.5", { decimals: 0 })} />
                <ConstraintLine label="Max foreign currency" value={formatPercent(settings?.constraints?.max_foreign_currency_weight ?? "0.55", { decimals: 0 })} />
                <ConstraintLine
                  label="Holding goal"
                  value={`${plan.recommended.before.holdings_count} / ${settings?.constraints?.min_holdings ?? 8}`}
                />
              </div>
              <Link
                href="/settings#constraints"
                className="focus-ring mt-3 inline-flex items-center gap-1 rounded-full text-[10px] font-medium text-accent"
              >
                Edit the rules <ArrowUpRight className="size-3" />
              </Link>
            </section>
          </FadeIn>

          <FadeIn delay={0.12}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                Inputs matter
              </h2>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                The engine uses cached prices, your health scores, the current book and your
                broker fee schedule. It has no view on where prices go next.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3">
                <div>
                  <div className="text-[9px] uppercase tracking-[0.08em] text-muted-2">
                    Deployable
                  </div>
                  <div className="numeric mt-1 text-[11.5px] font-medium text-foreground-soft">
                    <Money value={plan.deployable_nok} decimals={0} />
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-[0.08em] text-muted-2">
                    Candidates
                  </div>
                  <div className="numeric mt-1 text-[11.5px] font-medium text-foreground-soft">
                    {plan.candidate_count}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-[0.08em] text-muted-2">Fees</div>
                  <div className="mt-1 text-[11.5px] font-medium text-foreground-soft">
                    {plan.fee_schedule_configured ? "Entered" : "Not set"}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1.5 text-[9px] text-muted-2">
                <Compass className="size-3" />
                Objective weights: diversification 35% · quality 25% · income 25% · headroom 15%
              </div>
            </section>
          </FadeIn>
        </aside>
      </div>

      <FollowUpDialog
        open={notesOpen}
        onOpenChange={setNotesOpen}
        onSave={savePartial}
        pending={mark.isPending}
      />
      <ResponseDialog
        open={logOpen}
        onOpenChange={setLogOpen}
        current={followed}
        notes={notes}
        onNotes={setNotes}
        onChoose={(status) => {
          mark.mutate({ id: plan.id, status, note: notes.trim() || undefined });
        }}
        pending={mark.isPending}
      />
    </div>
  );
}

function ConstraintLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-[10px]">
      <span className="text-muted">{label}</span>
      <span className="numeric font-medium text-foreground-soft">{value}</span>
    </div>
  );
}

function ResponseDialog({
  open,
  onOpenChange,
  current,
  notes,
  onNotes,
  onChoose,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: Suggestion["followed"];
  notes: string;
  onNotes: (notes: string) => void;
  onChoose: (status: "YES" | "NO" | "PARTIAL") => void;
  pending: boolean;
}) {
  const [selected, setSelected] = useState<"YES" | "NO" | "PARTIAL">(
    current === "UNKNOWN" ? "YES" : current,
  );
  useEffect(() => {
    if (open) setSelected(current === "UNKNOWN" ? "YES" : current);
  }, [current, open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>Update your response</DialogTitle>
        <DialogDescription>
          What happened with this month&apos;s plan? This only changes your local decision log.
        </DialogDescription>
        <div className="mt-4 flex flex-wrap gap-2">
          <Segmented<"YES" | "NO" | "PARTIAL">
            value={selected}
            onChange={setSelected}
            options={[
              { value: "YES", label: "Followed" },
              { value: "NO", label: "Skipped" },
              { value: "PARTIAL", label: "Something else" },
            ]}
          />
        </div>
        <Textarea
          value={notes}
          onChange={(event) => onNotes(event.target.value)}
          className="mt-4 min-h-24"
          placeholder="Optional note for your future self…"
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => onChoose(selected)}>
            Save response
          </Button>
        </div>
        <p className="mt-2 text-[9.5px] text-muted-2">
          The response is stored only in your local database.
        </p>
      </DialogContent>
    </Dialog>
  );
}
