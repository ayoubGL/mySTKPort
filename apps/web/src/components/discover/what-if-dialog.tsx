"use client";

import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Info, LoaderCircle, MessageCircle, RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { Money, Percent } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";
import type { Candidate } from "@/lib/api";
import { cn, formatPercent, parseNumber } from "@/lib/utils";

function Delta({
  label,
  before,
  after,
  delta,
  kind,
}: {
  label: string;
  before: string;
  after: string;
  delta: string;
  kind: "money" | "percent" | "number";
}) {
  const positive = parseNumber(delta) >= 0;
  return (
    <div className="rounded-2xl border border-border bg-surface/55 px-3.5 py-3">
      <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className="numeric text-[11px] text-muted">
          {kind === "money" ? (
            <Money value={before} decimals={0} />
          ) : kind === "number" ? (
            Number(before).toFixed(1)
          ) : (
            <Percent value={before} />
          )}
        </span>
        <ArrowRight className="size-2.5 text-muted-2" />
        <span className="numeric text-[13px] font-semibold text-foreground">
          {kind === "money" ? (
            <Money value={after} decimals={0} />
          ) : kind === "number" ? (
            Number(after).toFixed(1)
          ) : (
            <Percent value={after} />
          )}
        </span>
      </div>
      <div
        className={cn(
          "mt-1 text-[9.5px]",
          positive ? "text-healthy" : "text-danger",
        )}
      >
        {kind === "money" ? (
          <Money value={delta} decimals={0} signed />
        ) : kind === "number" ? (
          `${Number(delta) > 0 ? "+" : ""}${Number(delta).toFixed(2)}`
        ) : (
          <Percent value={delta} decimals={2} signed />
        )}
      </div>
    </div>
  );
}

export function WhatIfDialog({
  candidate,
  open,
  onOpenChange,
  amountNok,
}: {
  candidate: Candidate | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  amountNok: number;
}) {
  const mutation = useMutation({
    mutationFn: () =>
      api.whatIf({
        additions: candidate
          ? [{ ticker: candidate.ticker, amount_nok: String(amountNok) }]
          : [],
        note: "Discover sandbox preview",
      }),
  });

  useEffect(() => {
    if (open && candidate) mutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, candidate?.ticker, amountNok]);

  if (!candidate) return null;
  const result = mutation.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>
          What if you added <Money value={amountNok} decimals={0} /> of {candidate.ticker}?
        </DialogTitle>
        <DialogDescription>
          An ephemeral composition check. Nothing is saved, recorded or sent anywhere.
        </DialogDescription>

        {mutation.isPending ? (
          <div className="flex h-48 flex-col items-center justify-center gap-3 text-[12px] text-muted">
            <LoaderCircle className="size-5 animate-spin text-accent" />
            Running the sandbox…
          </div>
        ) : mutation.isError ? (
          <div className="mt-5 rounded-xl border border-danger/20 bg-danger-soft p-4">
            <p className="text-[12px] text-danger">{errorMessage(mutation.error)}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => mutation.mutate()}
            >
              <RotateCw /> Try again
            </Button>
          </div>
        ) : result ? (
          <>
            <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <Delta
                label="Portfolio yield"
                before={result.before.current_yield}
                after={result.after.current_yield}
                delta={result.deltas.current_yield ?? "0"}
                kind="percent"
              />
              <Delta
                label="Income run-rate"
                before={result.before.income_nok}
                after={result.after.income_nok}
                delta={result.deltas.income_nok ?? "0"}
                kind="money"
              />
              <Delta
                label="Largest position"
                before={result.before.largest_weight}
                after={result.after.largest_weight}
                delta={result.deltas.largest_weight ?? "0"}
                kind="percent"
              />
              <Delta
                label="Health score"
                before={result.before.health_score ?? "0"}
                after={result.after.health_score ?? "0"}
                delta={result.deltas.health_score ?? "0"}
                kind="number"
              />
            </div>

            <div className="mt-4 grid gap-4 rounded-2xl border border-border bg-surface/40 p-4 sm:grid-cols-2">
              <div>
                <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">
                  Sector weights after
                </div>
                <div className="mt-2 space-y-1.5">
                  {Object.entries(result.after.sector_weights)
                    .sort((a, b) => parseNumber(b[1]) - parseNumber(a[1]))
                    .slice(0, 5)
                    .map(([sector, weight]) => (
                      <div key={sector} className="flex items-center justify-between text-[10px]">
                        <span className="text-muted">{sector}</span>
                        <span className="numeric font-medium text-foreground-soft">
                          {formatPercent(weight)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.09em] text-muted-2">
                  Scenario notes
                </div>
                <div className="mt-2 space-y-2">
                  {result.notes.map((note) => (
                    <div key={note} className="flex items-start gap-1.5 text-[9.5px] leading-relaxed text-muted">
                      <Info className="mt-0.5 size-2.5 shrink-0" />
                      <span>{note}</span>
                    </div>
                  ))}
                  {candidate.health_status === "RED_FLAG" ? (
                    <div className="rounded-lg border border-danger/15 bg-danger-soft px-2 py-1.5 text-[9.5px] leading-relaxed text-danger">
                      This candidate is red-flagged. The monthly engine would never fund it, even
                      though this sandbox can show the arithmetic.
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <span className="text-[9.5px] text-muted-2">
                Scenario based on stated assumptions. Not a forecast or advice.
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
                <Button asChild size="sm">
                  <Link href={`/assistant?context=what-if&ticker=${candidate.ticker}`}>
                    <MessageCircle /> Discuss
                  </Link>
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
