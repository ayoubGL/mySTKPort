"use client";

import { ChevronDown, Loader2, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { ErrorState } from "@/components/common/error-state";
import { IdeaStats, ReturnText, ScoreBreakdown, ScoreDial, VerdictPill } from "@/components/simple/idea-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import {
  simpleApi,
  useIdeas,
  useIdeasMutation,
  type Idea,
  type SearchHit,
} from "@/lib/simple-api";
import { cn, formatNOK, formatPercent, parseNumber } from "@/lib/utils";

type Filter = "All" | "Energy" | "Shipping" | "Mine" | "Other";

function SearchBox() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Idea | null>(null);
  const [error, setError] = useState<string | null>(null);
  const track = useIdeasMutation((hit: SearchHit) => simpleApi.track(hit.ticker, hit.name));

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits(null);
      return;
    }
    const handle = window.setTimeout(() => {
      setLoading(true);
      simpleApi
        .search(q)
        .then((rows) => setHits(rows))
        .catch(() => setHits([]))
        .finally(() => setLoading(false));
    }, 350);
    return () => window.clearTimeout(handle);
  }, [query]);

  const check = (hit: SearchHit) => {
    setError(null);
    track.mutate(hit, {
      onSuccess: (data) => {
        const result = (data as { idea?: Idea | null }).idea ?? null;
        setChecked(result);
        setQuery("");
        setHits(null);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-2" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search any stock, e.g. Kongsberg, DNB, Apple…"
          className="h-12 rounded-2xl pl-11 pr-10 text-[14px]"
          aria-label="Search stocks"
        />
        {loading || track.isPending ? (
          <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" />
        ) : query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="focus-ring absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <AnimatePresence>
        {hits ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="absolute inset-x-0 top-[54px] z-20 overflow-hidden rounded-2xl border border-border bg-card shadow-float"
          >
            {hits.length === 0 ? (
              <div className="px-4 py-5 text-[12.5px] text-muted">No matches.</div>
            ) : (
              <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                {hits.map((hit) => (
                  <li key={hit.ticker} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-foreground">{hit.name}</div>
                      <div className="text-[11px] text-muted-2">
                        {hit.ticker}
                        {hit.exchange ? ` · ${hit.exchange}` : ""}
                      </div>
                    </div>
                    {hit.tracked ? (
                      <span className="text-[11px] text-muted">On your list</span>
                    ) : (
                      <Button size="sm" variant="soft" disabled={track.isPending} onClick={() => check(hit)}>
                        {track.isPending && track.variables?.ticker === hit.ticker ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Plus />
                        )}
                        Check it
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {error ? <p className="mt-2 text-[12px] text-danger">{error}</p> : null}
      {checked ? (
        <Card className="mt-3 flex items-center gap-4 p-4">
          <ScoreDial score={checked.score} tone={checked.tone} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-foreground">{checked.name}</span>
              <VerdictPill tone={checked.tone} label={checked.verdict} />
            </div>
            <p className="mt-1 text-[12px] text-muted">{checked.reasons[0] ?? "Added to your list."}</p>
          </div>
          <button
            type="button"
            onClick={() => setChecked(null)}
            className="focus-ring rounded-full p-1 text-muted hover:text-foreground"
            aria-label="Dismiss"
          >
            <X className="size-4" />
          </button>
        </Card>
      ) : null}
    </div>
  );
}

function IdeaRow({ idea, rank, onRemove }: { idea: Idea; rank: number; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="focus-ring flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface/70 sm:gap-4 sm:px-5"
      >
        <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-muted-2">{rank}</span>
        <ScoreDial score={idea.score} tone={idea.tone} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-foreground">
              {idea.name}
            </span>
            {idea.held ? (
              <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent">
                You own
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-2">
            {idea.ticker} · {idea.theme}
          </div>
        </div>
        <div className="hidden w-20 text-right text-[12px] sm:block">
          <div className="tabular-nums text-foreground">
            {parseNumber(idea.dividend_yield) > 0 ? formatPercent(idea.dividend_yield) : "–"}
          </div>
          <div className="text-[10px] text-muted-2">dividend</div>
        </div>
        <div className="hidden w-16 text-right text-[12px] md:block">
          <ReturnText value={idea.one_year_return} />
          <div className="text-[10px] text-muted-2">1 year</div>
        </div>
        <VerdictPill tone={idea.tone} label={idea.verdict} className="hidden sm:inline-flex" />
        <ChevronDown className={cn("size-4 shrink-0 text-muted-2 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-4 px-4 pb-5 pl-[52px] sm:px-5 sm:pl-[76px]">
              <VerdictPill tone={idea.tone} label={idea.verdict} className="sm:hidden" />
              <IdeaStats idea={idea} />
              <ul className="space-y-1.5">
                {idea.reasons.map((reason) => (
                  <li key={reason} className="flex gap-2 text-[12.5px] leading-relaxed text-foreground-soft">
                    <span className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-2" />
                    {reason}
                  </li>
                ))}
              </ul>
              {parseNumber(idea.income_per_1000_nok) > 0 ? (
                <p className="text-[12px] text-muted">
                  1,000 kr invested would have paid about{" "}
                  <span className="font-medium text-foreground">
                    {formatNOK(idea.income_per_1000_nok, { decimals: 0 })}
                  </span>{" "}
                  a year at last year&apos;s dividend.
                </p>
              ) : null}
              <ScoreBreakdown idea={idea} />
              {onRemove ? (
                <Button size="sm" variant="ghost" onClick={onRemove}>
                  <Trash2 /> Remove from my list
                </Button>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </li>
  );
}

export default function IdeasPage() {
  const ideas = useIdeas();
  const [filter, setFilter] = useState<Filter>("All");
  const refresh = useIdeasMutation(() => simpleApi.refreshIdeas());
  const remove = useIdeasMutation((id: number) => simpleApi.untrack(id));

  const data = ideas.data;
  const needsData = !!data && data.ideas.length > 0 && data.waiting_for_data === data.ideas.length;
  const hasOther = !!data?.ideas.some((idea) => !idea.in_universe && !idea.held);

  const visible = useMemo(() => {
    const list = data?.ideas ?? [];
    switch (filter) {
      case "Energy":
      case "Shipping":
        return list.filter((idea) => idea.theme === filter);
      case "Mine":
        return list.filter((idea) => idea.held);
      case "Other":
        return list.filter((idea) => !idea.in_universe);
      default:
        return list;
    }
  }, [data, filter]);

  const filters: { value: Filter; label: string }[] = [
    { value: "All", label: "All" },
    { value: "Energy", label: "Energy" },
    { value: "Shipping", label: "Shipping" },
    { value: "Mine", label: "I own" },
    ...(hasOther ? [{ value: "Other" as Filter, label: "Other" }] : []),
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-foreground sm:text-[40px]">
            Ideas
          </h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-muted">
            Equinor, energy and shipping on Oslo Børs, ranked by one simple score. Search to check
            any other stock.
          </p>
        </div>
        <Button variant="secondary" onClick={() => refresh.mutate(undefined)} disabled={refresh.isPending}>
          {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {refresh.isPending ? "Updating…" : "Update prices"}
        </Button>
      </header>

      <SearchBox />

      {ideas.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </div>
      ) : ideas.isError ? (
        <ErrorState error={ideas.error} onRetry={() => ideas.refetch()} />
      ) : needsData ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <RefreshCw className="size-6 text-accent" />
          <h2 className="text-[16px] font-semibold text-foreground">Load today&apos;s market data</h2>
          <p className="max-w-sm text-[12.5px] text-muted">
            Fetches prices, dividends and key numbers for {data?.ideas.length} stocks. Takes about
            half a minute.
          </p>
          <Button onClick={() => refresh.mutate(undefined)} disabled={refresh.isPending}>
            {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {refresh.isPending ? "Loading…" : "Load data"}
          </Button>
        </Card>
      ) : data ? (
        <>
          {data.pick ? (
            <Card className="relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-mint/20 blur-3xl" />
              <div className="relative flex items-start gap-4">
                <ScoreDial score={data.pick.idea.score} tone={data.pick.idea.tone} size={56} />
                <div className="min-w-0 flex-1">
                  <div className="eyebrow">Top pick this month</div>
                  <h2 className="mt-1 text-[20px] font-semibold tracking-[-0.025em] text-foreground">
                    {data.pick.headline}
                  </h2>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{data.pick.why}</p>
                  {data.pick.runner_up ? (
                    <p className="mt-2 text-[12px] text-muted-2">
                      Runner-up: {data.pick.runner_up.name} ({data.pick.runner_up.score})
                    </p>
                  ) : null}
                </div>
              </div>
            </Card>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented options={filters} value={filter} onChange={setFilter} />
            <span className="text-[11px] text-muted-2">{visible.length} stocks</span>
          </div>

          <Card className="overflow-hidden p-0">
            {visible.length === 0 ? (
              <div className="px-5 py-10 text-center text-[12.5px] text-muted">
                {filter === "Mine" ? "You don't own any of these yet." : "Nothing here yet."}
              </div>
            ) : (
              <ul>
                {visible.map((idea, index) => (
                  <IdeaRow
                    key={idea.ticker}
                    idea={idea}
                    rank={index + 1}
                    onRemove={idea.in_universe || idea.held ? undefined : () => remove.mutate(idea.watchlist_id)}
                  />
                ))}
              </ul>
            )}
          </Card>

          <p className="text-[11px] leading-relaxed text-muted-2">
            {data.method} Oslo energy and shipping dividends go up and down with oil and freight
            rates, so last year&apos;s dividend may not repeat.
          </p>
        </>
      ) : null}
    </div>
  );
}
