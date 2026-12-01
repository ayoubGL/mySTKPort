"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Coins,
  Loader2,
  PartyPopper,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage, type NordnetCommit, type NordnetPreview } from "@/lib/api";
import { cn, formatNOK, formatDate } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = {
  BUY: "Buys",
  SELL: "Sales",
  DIVIDEND: "Dividends",
  DEPOSIT: "Deposits",
  WITHDRAWAL: "Withdrawals",
  FEE: "Fees & refunds",
};
const ROW_LABEL: Record<string, string> = {
  BUY: "Bought",
  SELL: "Sold",
  DIVIDEND: "Dividend",
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  FEE: "Fee",
};

function monthYear(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(
    new Date(`${iso}T12:00:00`),
  );
}

function Check_({ ok, title, detail }: { ok: boolean; title: string; detail: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
          ok ? "bg-healthy text-white" : "bg-watch text-white",
        )}
      >
        {ok ? <Check className="size-3" strokeWidth={3} /> : <CircleAlert className="size-3" />}
      </span>
      <div className="min-w-0">
        <div className="text-foreground text-[13px] font-medium">{title}</div>
        <div className="text-muted mt-0.5 text-[12px] leading-relaxed">{detail}</div>
      </div>
    </li>
  );
}

/** Nordnet export: verify against Nordnet's own balances, then import what's new. */
export function NordnetImport({
  file,
  preview,
  onCancel,
}: {
  file: File;
  preview: NordnetPreview;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [replaceManual, setReplaceManual] = useState(preview.manual_count > 0);
  const [done, setDone] = useState<NordnetCommit | null>(null);
  const commit = useMutation({
    mutationFn: () => api.nordnetCommit(file, replaceManual),
    onSuccess: (result) => {
      setDone(result);
      for (const key of [
        "imports",
        "portfolio",
        "plan",
        "dividends",
        "transactions",
        "holding",
        "simple",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });

  if (done) return <NordnetDone result={done} onAgain={onCancel} />;

  const upToDate = preview.new === 0;
  const verified = preview.cash.matches && preview.holdings_match && !preview.problems.length;
  const newInstruments = preview.instruments.filter((i) => !i.known);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-card border-border bg-card shadow-soft overflow-hidden border"
    >
      {/* Header */}
      <div className="bg-sidebar text-sidebar-foreground flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] text-[13px] font-bold tracking-tight text-[#a8e6c9]">
            N
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold">Nordnet export</h2>
              {verified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#a8e6c9]/15 px-2 py-0.5 text-[10px] font-semibold text-[#a8e6c9]">
                  <ShieldCheck className="size-3" /> Verified
                </span>
              ) : null}
            </div>
            <p className="text-sidebar-foreground/65 mt-0.5 truncate text-[11.5px]">
              {preview.rows} rows · {monthYear(preview.date_from)} – {monthYear(preview.date_to)}
              {preview.account ? ` · into ${preview.account.name}` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-baseline gap-4 sm:text-right">
          <div>
            <div className="text-[24px] leading-none font-semibold tabular-nums">{preview.new}</div>
            <div className="text-sidebar-foreground/60 mt-1 text-[10.5px]">new</div>
          </div>
          <div>
            <div className="text-sidebar-foreground/45 text-[24px] leading-none font-semibold tabular-nums">
              {preview.already_imported}
            </div>
            <div className="text-sidebar-foreground/60 mt-1 text-[10.5px]">already in</div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 px-5 py-5 sm:px-6 lg:grid-cols-[1.1fr_1fr]">
        {/* Checks */}
        <section>
          <h3 className="text-muted mb-3 text-[11px] font-semibold tracking-[0.1em] uppercase">
            Checked against Nordnet
          </h3>
          <ul className="space-y-3.5">
            <Check_
              ok={preview.cash.matches}
              title={preview.cash.matches ? "Cash matches Nordnet" : "Cash doesn't add up"}
              detail={
                preview.cash.matches ? (
                  <>
                    Every row adds up to Nordnet&apos;s own balance, ending at{" "}
                    <span className="text-foreground font-medium tabular-nums">
                      {formatNOK(preview.cash.nordnet ?? 0, { decimals: 2 })}
                    </span>
                    .
                  </>
                ) : (
                  (preview.problems[0] ?? "The rows don't add up to Nordnet's balance.")
                )
              }
            />
            <Check_
              ok={preview.holdings_match}
              title={preview.holdings_match ? "Holdings match Nordnet" : "Holdings differ"}
              detail={
                preview.holdings.length ? (
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {preview.holdings.map((h) => (
                      <span
                        key={h.isin}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
                          h.matches
                            ? "border-border text-foreground-soft"
                            : "border-watch/40 text-watch",
                        )}
                      >
                        {h.name}
                        <span className="text-muted-2 tabular-nums">
                          {Number(h.quantity).toLocaleString("nb-NO", { maximumFractionDigits: 4 })}
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  "No holdings in this file."
                )
              }
            />
            <Check_
              ok={!preview.warnings.length}
              title={preview.warnings.length ? "Starts mid-way" : "Complete history"}
              detail={
                preview.warnings[0] ??
                (upToDate
                  ? "Everything in this file is already in your portfolio."
                  : "Rows imported before are recognised and skipped, so you can drop the full export every month.")
              }
            />
          </ul>
        </section>

        {/* What will happen */}
        <section className="space-y-4">
          {!upToDate ? (
            <div>
              <h3 className="text-muted mb-2.5 text-[11px] font-semibold tracking-[0.1em] uppercase">
                Adding
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(preview.by_type).map(([type, count]) => (
                  <span
                    key={type}
                    className="bg-surface text-foreground-soft inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px]"
                  >
                    <span className="text-foreground font-semibold tabular-nums">{count}</span>
                    {TYPE_LABEL[type] ?? type}
                  </span>
                ))}
              </div>
              <ul className="divide-border/70 mt-3 divide-y">
                {preview.recent.map((r, i) => {
                  const amount = Number(r.amount ?? 0);
                  return (
                    <li key={i} className="flex items-center gap-2.5 py-1.5 text-[12px]">
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-lg",
                          amount >= 0 ? "bg-healthy-soft text-healthy" : "bg-surface text-muted",
                        )}
                      >
                        {r.type === "FEE" ? (
                          <Receipt className="size-3" />
                        ) : amount >= 0 ? (
                          <ArrowDownLeft className="size-3" />
                        ) : (
                          <ArrowUpRight className="size-3" />
                        )}
                      </span>
                      <span className="text-foreground min-w-0 flex-1 truncate">
                        {ROW_LABEL[r.type] ?? r.type}
                        {r.name ? <span className="text-muted"> · {r.name}</span> : null}
                        {r.quantity ? (
                          <span className="text-muted-2">
                            {" "}
                            ×
                            {Number(r.quantity).toLocaleString("nb-NO", {
                              maximumFractionDigits: 4,
                            })}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-muted-2 shrink-0 text-[11px]">
                        {formatDate(r.date)}
                      </span>
                      <span
                        className={cn(
                          "w-20 shrink-0 text-right tabular-nums",
                          amount >= 0 ? "text-healthy" : "text-foreground-soft",
                        )}
                      >
                        {amount > 0 ? "+" : ""}
                        {formatNOK(amount, { decimals: amount % 1 ? 2 : 0 })}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {newInstruments.length ? (
                <p className="text-muted mt-3 flex items-start gap-1.5 text-[11.5px]">
                  <Sparkles className="text-accent mt-0.5 size-3 shrink-0" />
                  New in your portfolio: {newInstruments.map((i) => i.name).join(", ")}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="bg-surface flex h-full flex-col items-center justify-center gap-2 rounded-2xl px-4 py-8 text-center">
              <Check className="text-healthy size-5" />
              <div className="text-foreground text-[14px] font-semibold">
                You&apos;re up to date
              </div>
              <p className="text-muted max-w-xs text-[12px]">
                Nothing new since your last import. Come back after your next Nordnet export.
              </p>
            </div>
          )}

          {preview.first_import && preview.manual_count > 0 && !upToDate ? (
            <label className="border-border flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3.5">
              <span>
                <span className="text-foreground block text-[12.5px] font-medium">
                  Replace {preview.manual_count} hand-entered{" "}
                  {preview.manual_count === 1 ? "transaction" : "transactions"}
                </span>
                <span className="text-muted mt-0.5 block text-[11.5px] leading-relaxed">
                  The export has the full, exact history. A backup is made first.
                </span>
              </span>
              <Switch checked={replaceManual} onCheckedChange={setReplaceManual} />
            </label>
          ) : null}
        </section>
      </div>

      <div className="border-border bg-surface/50 flex flex-col-reverse gap-2 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <Button variant="ghost" onClick={onCancel}>
          <RotateCcw /> Choose another file
        </Button>
        <div className="flex items-center gap-3">
          {commit.isError ? (
            <span className="text-danger text-[12px]">{errorMessage(commit.error)}</span>
          ) : null}
          {!upToDate ? (
            <Button
              size="lg"
              onClick={() => commit.mutate()}
              disabled={commit.isPending || !preview.cash.matches}
            >
              {commit.isPending ? <Loader2 className="animate-spin" /> : <Check />}
              Import {preview.new} {preview.new === 1 ? "transaction" : "transactions"}
            </Button>
          ) : (
            <Button asChild size="lg" variant="secondary">
              <Link href="/portfolio">
                See holdings <ArrowRight />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function NordnetDone({ result, onAgain }: { result: NordnetCommit; onAgain: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="rounded-card border-border bg-card shadow-soft flex flex-col items-center gap-3 border px-6 py-12 text-center"
    >
      <span className="bg-healthy-soft text-healthy flex size-12 items-center justify-center rounded-2xl">
        <PartyPopper className="size-5" />
      </span>
      <h2 className="font-display text-foreground text-[26px] tracking-[-0.02em]">
        {result.imported} {result.imported === 1 ? "transaction" : "transactions"} imported
      </h2>
      <p className="text-muted max-w-md text-[12.5px] leading-relaxed">
        Your portfolio now matches Nordnet
        {result.cash.nordnet ? (
          <>
            {" "}
            · cash{" "}
            <span className="text-foreground font-medium">
              {formatNOK(result.cash.nordnet, { decimals: 2 })}
            </span>
          </>
        ) : null}
        .
        {result.removed_manual
          ? ` Replaced ${result.removed_manual} hand-entered ${result.removed_manual === 1 ? "transaction" : "transactions"} (backup saved).`
          : ""}
        {result.new_instruments.length
          ? ` Added ${result.new_instruments.map((i) => i.name).join(", ")}.`
          : ""}
      </p>
      {result.note ? <p className="text-muted-2 text-[11.5px]">{result.note}</p> : null}
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/portfolio">
            See holdings <ArrowRight />
          </Link>
        </Button>
        <Button variant="ghost" onClick={onAgain}>
          Import another file
        </Button>
      </div>
      <p className="text-muted-2 mt-4 flex items-center gap-1.5 text-[11.5px]">
        <Coins className="size-3" />
        Next month: export again from Nordnet and drop it here. Only new rows are added.
      </p>
    </motion.div>
  );
}
