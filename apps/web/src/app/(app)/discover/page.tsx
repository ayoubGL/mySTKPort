"use client";

import {
  Compass,
  Layers3,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { FadeIn } from "@/components/common/fade-in";
import { ErrorState } from "@/components/common/error-state";
import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import { AddCandidateDialog } from "@/components/discover/add-candidate-dialog";
import { ComparisonDialog } from "@/components/discover/comparison-dialog";
import { WhatIfDialog } from "@/components/discover/what-if-dialog";
import { HoldingAvatar } from "@/components/overview/holdings-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { useRefreshData, useRemoveWatchlist, useSettings, useWatchlist } from "@/hooks/use-app-data";
import type { Candidate } from "@/lib/api";
import { cn, parseNumber } from "@/lib/utils";

type SortKey = "health" | "yield" | "name";

function DiscoverSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-9 w-80 max-w-full" />
        <Skeleton className="mt-3 h-3 w-[30rem] max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[110px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[320px] rounded-card" />
        ))}
      </div>
    </div>
  );
}

export default function DiscoverPage() {
  const watchlistQuery = useWatchlist();
  const settings = useSettings();
  const remove = useRemoveWatchlist();
  const refresh = useRefreshData();
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("all");
  const [health, setHealth] = useState("all");
  const [sort, setSort] = useState<SortKey>("health");
  const [selected, setSelected] = useState<number[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [whatIfCandidate, setWhatIfCandidate] = useState<Candidate | null>(null);

  const items = useMemo(() => watchlistQuery.data?.items ?? [], [watchlistQuery.data]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const result = items.filter((candidate) => {
      const matchesQuery =
        !normalized ||
        candidate.ticker.toLowerCase().includes(normalized) ||
        candidate.name.toLowerCase().includes(normalized);
      const matchesSector = sector === "all" || candidate.sector === sector;
      const matchesHealth = health === "all" || candidate.health_status === health;
      return matchesQuery && matchesSector && matchesHealth;
    });
    return [...result].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "yield") return parseNumber(b.current_yield) - parseNumber(a.current_yield);
      return (b.health_score ?? -1) - (a.health_score ?? -1);
    });
  }, [health, items, query, sector, sort]);

  const sectors = useMemo(
    () =>
      [...new Set(items.map((candidate) => candidate.sector).filter((value): value is string => Boolean(value)))].sort(),
    [items],
  );
  const selectedCandidates = selected
    .map((id) => items.find((candidate) => candidate.instrument_id === id))
    .filter((candidate): candidate is Candidate => Boolean(candidate));

  const toggleSelected = (candidate: Candidate) => {
    setSelected((current) => {
      if (current.includes(candidate.instrument_id)) {
        return current.filter((id) => id !== candidate.instrument_id);
      }
      if (current.length >= 3) {
        toast.info("Compare up to three candidates at once.");
        return current;
      }
      return [...current, candidate.instrument_id];
    });
  };

  const averageYield =
    items.length > 0
      ? items.reduce((total, candidate) => total + parseNumber(candidate.current_yield), 0) /
        items.length
      : 0;
  const healthyCount = items.filter((candidate) => candidate.health_status === "HEALTHY").length;
  const budget = parseNumber(settings.data?.monthly_budget) || 1000;

  if (watchlistQuery.isPending) return <DiscoverSkeleton />;
  if (watchlistQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Discover"
          title="Look beyond the obvious."
          description="The watchlist could not be loaded."
        />
        <ErrorState error={watchlistQuery.error} onRetry={() => void watchlistQuery.refetch()} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Discover"
        title="Look beyond the obvious."
        description="A watchlist is a place to study, not a shopping cart. The same health model, gap analysis and an ephemeral what-if before any real decision."
        actions={
          <>
            <Button
              variant="secondary"
              size="icon"
              onClick={() =>
                refresh.mutate(undefined, {
                  onSuccess: (result) =>
                    toast.success(
                      result.status === "skipped" ? "Demo data is static" : "Market data refreshed",
                      {
                        description:
                          result.status === "skipped"
                            ? result.warnings[0]
                            : `${result.prices} price rows · ${result.health_scores} health scores updated`,
                      },
                    ),
                  onError: () => toast.error("Refresh failed. Cached data remains visible."),
                })
              }
              disabled={refresh.isPending}
              aria-label="Refresh market data"
            >
              <RefreshCw className={cn("size-4", refresh.isPending && "animate-spin")} />
            </Button>
            <AddCandidateDialog />
          </>
        }
      />

      <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">On the watchlist</div>
          <div className="mt-2.5 text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground">
            {items.length}
          </div>
          <div className="mt-2.5 text-[10.5px] text-muted">{healthyCount} with healthy scores</div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Average yield</div>
          <Percent
            value={averageYield}
            decimals={2}
            className="mt-2.5 block text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">Not adjusted for dividend risk</div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Missing sectors</div>
          <div className="mt-2.5 text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground">
            {watchlistQuery.data?.missing_sectors.length ?? 0}
          </div>
          <div className="mt-2.5 truncate text-[10.5px] text-muted">
            {(watchlistQuery.data?.missing_sectors ?? []).join(", ") || "No gaps represented"}
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Next what-if</div>
          <Money
            value={budget}
            decimals={0}
            className="mt-2.5 block text-[25px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2.5 text-[10.5px] text-muted">Uses your monthly budget</div>
        </div>
      </div>

      <div className="mt-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-soft">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-1.5 text-[10px] font-medium text-muted">
            <Layers3 className="size-3 text-muted-2" /> Held sectors
          </span>
          {(watchlistQuery.data?.sectors_held ?? []).map((item) => (
            <Badge key={item} variant="neutral">
              {item}
            </Badge>
          ))}
          {(watchlistQuery.data?.missing_sectors ?? []).length ? (
            <>
              <span className="mx-1 h-3 w-px bg-border" />
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-watch">
                <Sparkles className="size-3" /> Watchlist adds
              </span>
              {(watchlistQuery.data?.missing_sectors ?? []).map((item) => (
                <Badge key={item} variant="watch">
                  {item}
                </Badge>
              ))}
            </>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 rounded-card border border-border bg-card px-4 py-3 shadow-soft sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-2" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search candidates"
            className="h-9 rounded-full pl-8.5 text-[12px]"
            aria-label="Search watchlist"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Select
            value={sector}
            onChange={(event) => setSector(event.target.value)}
            className="h-9 w-40 rounded-full text-[11.5px]"
            aria-label="Filter candidates by sector"
          >
            <option value="all">All sectors</option>
            {sectors.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
          <Select
            value={health}
            onChange={(event) => setHealth(event.target.value)}
            className="h-9 w-36 rounded-full text-[11.5px]"
            aria-label="Filter candidates by health"
          >
            <option value="all">All health</option>
            <option value="HEALTHY">Healthy</option>
            <option value="WATCH">Watch</option>
            <option value="RED_FLAG">Red flag</option>
            <option value="INSUFFICIENT_DATA">No data</option>
          </Select>
          <Select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="h-9 w-36 rounded-full text-[11.5px]"
            aria-label="Sort candidates"
          >
            <option value="health">Health first</option>
            <option value="yield">Yield first</option>
            <option value="name">Name</option>
          </Select>
        </div>
      </div>

      {selectedCandidates.length >= 2 ? (
        <div className="sticky bottom-20 z-20 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-accent/20 bg-card/95 px-4 py-3 shadow-float backdrop-blur-xl lg:bottom-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-muted-2">
              Compare
            </span>
            {selectedCandidates.map((candidate) => (
              <span
                key={candidate.instrument_id}
                className="inline-flex items-center gap-1.5 rounded-full border border-accent/15 bg-accent-soft px-2.5 py-1 text-[10.5px] font-medium text-accent"
              >
                {candidate.ticker}
                <button
                  type="button"
                  onClick={() => toggleSelected(candidate)}
                  aria-label={`Remove ${candidate.ticker} from comparison`}
                >
                  <X className="size-2.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
              Clear
            </Button>
            <Button size="sm" onClick={() => setCompareOpen(true)}>
              Compare {selectedCandidates.length}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((candidate, index) => (
          <FadeIn key={candidate.instrument_id} delay={Math.min(0.02 * index, 0.16)}>
            <CandidateCard
              candidate={candidate}
              budget={budget}
              selected={selected.includes(candidate.instrument_id)}
              onSelect={() => toggleSelected(candidate)}
              onWhatIf={() => setWhatIfCandidate(candidate)}
              onRemove={() =>
                remove.mutate(candidate.watchlist_id, {
                  onSuccess: () => {
                    toast.success(`${candidate.ticker} removed from the watchlist`);
                    setSelected((current) =>
                      current.filter((id) => id !== candidate.instrument_id),
                    );
                  },
                  onError: () => toast.error("Could not remove candidate"),
                })
              }
            />
          </FadeIn>
        ))}
        {filtered.length === 0 ? (
          <div className="col-span-full rounded-card border border-dashed border-border-strong bg-surface/55 px-6 py-12 text-center">
            <Compass className="mx-auto size-5 text-muted-2" />
            <p className="mt-3 text-[13px] font-medium text-foreground">
              {items.length ? "No candidates match those filters." : "Your watchlist is empty."}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[11px] leading-relaxed text-muted">
              {items.length
                ? "Clear the filters to see the whole universe again."
                : "Add a security you want to study. It stays separate from your real positions until you record a decision."}
            </p>
            <div className="mt-4 flex justify-center">
              <AddCandidateDialog
                trigger={
                  <Button variant="secondary" size="sm">
                    <Plus /> Add a candidate
                  </Button>
                }
              />
            </div>
          </div>
        ) : null}
      </div>

      <p className="mt-4 text-[9.5px] leading-relaxed text-muted-2">
        {(watchlistQuery.data?.notes ?? []).join(" ")} Health is an explainable heuristic, not a
        recommendation, credit rating or forecast.
      </p>

      <ComparisonDialog
        open={compareOpen}
        onOpenChange={setCompareOpen}
        candidates={selectedCandidates}
        onWhatIf={(candidate) => {
          setCompareOpen(false);
          setWhatIfCandidate(candidate);
        }}
      />
      <WhatIfDialog
        candidate={whatIfCandidate}
        open={Boolean(whatIfCandidate)}
        onOpenChange={(open) => !open && setWhatIfCandidate(null)}
        amountNok={budget}
      />
    </div>
  );
}

function CandidateCard({
  candidate,
  budget,
  selected,
  onSelect,
  onWhatIf,
  onRemove,
}: {
  candidate: Candidate;
  budget: number;
  selected: boolean;
  onSelect: () => void;
  onWhatIf: () => void;
  onRemove: () => void;
}) {
  const priceMissing = parseNumber(candidate.price) <= 0;
  return (
    <article
      className={cn(
        "relative flex h-full flex-col overflow-hidden rounded-card border bg-card p-4.5 shadow-soft transition-colors sm:p-5",
        selected ? "border-accent/35 ring-1 ring-accent/10" : "border-border",
      )}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1"
        style={{
          background:
            candidate.health_status === "HEALTHY"
              ? "var(--healthy)"
              : candidate.health_status === "WATCH"
                ? "var(--watch)"
                : candidate.health_status === "RED_FLAG"
                  ? "var(--danger)"
                  : "var(--border)",
          opacity: 0.65,
        }}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <HoldingAvatar ticker={candidate.ticker} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                {candidate.ticker}
              </h2>
              {candidate.held ? (
                <Badge variant="accent" className="px-1.5 py-0.5 text-[8px]">
                  held
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[10.5px] text-muted">{candidate.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={selected}
            aria-label={`${selected ? "Remove" : "Add"} ${candidate.ticker} ${selected ? "from" : "to"} comparison`}
            className={cn(
              "focus-ring flex size-6 items-center justify-center rounded-full border transition-colors",
              selected
                ? "border-accent bg-accent text-accent-foreground"
                : "border-border bg-surface text-muted hover:border-accent/30",
            )}
          >
            {selected ? <X className="size-3" /> : <Plus className="size-3" />}
          </button>
          <Tooltip content="Remove from watchlist">
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove ${candidate.ticker} from watchlist`}
              className="focus-ring flex size-6 items-center justify-center rounded-full text-muted-2 transition-colors hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 className="size-3" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{candidate.sector ?? "Unclassified"}</Badge>
        <span className="text-[9.5px] text-muted-2">{candidate.country ?? "Unknown"}</span>
        <span className="ml-auto">
          <HealthBadge status={candidate.health_status} score={candidate.health_score} />
        </span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-surface/50 px-3 py-3">
        <div>
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Yield</div>
          <div className="mt-1 text-[12px] font-medium text-foreground-soft">
            <Percent value={candidate.current_yield} decimals={2} />
          </div>
        </div>
        <div>
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">1Y price</div>
          <div
            className={cn(
              "mt-1 text-[12px] font-medium",
              parseNumber(candidate.one_year_return) >= 0 ? "text-healthy" : "text-danger",
            )}
          >
            <Percent value={candidate.one_year_return} signed />
          </div>
        </div>
        <div>
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Income / 1k</div>
          <div className="mt-1 text-[12px] font-medium text-foreground-soft">
            <Money value={candidate.income_per_1000_nok} decimals={0} />
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-muted">
        <Compass className="mt-0.5 size-3 shrink-0 text-accent/70" />
        <span>{candidate.sector_gap}</span>
      </div>
      {candidate.health_flags.length ? (
        <p className="mt-1.5 line-clamp-2 text-[9.5px] leading-relaxed text-watch">
          {candidate.health_flags[0]}
        </p>
      ) : null}
      {candidate.note ? (
        <p className="mt-1.5 line-clamp-2 text-[9.5px] italic leading-relaxed text-muted-2">
          “{candidate.note}”
        </p>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
        <div className="min-w-0">
          <div className="text-[8.5px] uppercase tracking-[0.08em] text-muted-2">Price</div>
          <div className="mt-0.5 text-[11px] text-muted">
            {priceMissing ? (
              "No cached price"
            ) : (
              <Money value={candidate.price} currency={candidate.currency} decimals={2} />
            )}
          </div>
        </div>
        <Button
          variant="soft"
          size="sm"
          disabled={priceMissing}
          onClick={onWhatIf}
          title={priceMissing ? "Refresh data to price this candidate" : undefined}
        >
          <RefreshCw className="size-3" />
          What if +<Money value={budget} decimals={0} />
        </Button>
      </div>
    </article>
  );
}
