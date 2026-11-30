"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import type { ImportPreview, ImportRow, NewInstrumentInput } from "@/lib/api";
import { cn } from "@/lib/utils";

export function ResolveDialog({
  open,
  onOpenChange,
  preview,
  row,
  onPreview,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preview: ImportPreview;
  row: ImportRow | null;
  onPreview: (preview: ImportPreview) => void;
}) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [search, setSearch] = useState("");
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("NOK");
  const [sector, setSector] = useState("");
  const [country, setCountry] = useState("");
  const [policy, setPolicy] = useState("UNKNOWN");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !row) return;
    setSelected(null);
    setMode("existing");
    setSearch(row.name ?? "");
    setTicker(row.ticker ?? "");
    setName(row.name ?? "");
    setCurrency(row.currency ?? "NOK");
    setSector("");
    setCountry("");
    setPolicy("UNKNOWN");
    setError(null);
  }, [open, row]);

  const matches = useQuery({
    queryKey: ["instrument-search", "resolve", search],
    queryFn: () => api.searchInstruments(search),
    enabled: open && search.trim().length >= 2 && mode === "existing",
    staleTime: 20_000,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!row) throw new Error("No row selected.");
      if (mode === "existing") {
        if (!selected) throw new Error("Select a matching instrument.");
        return api.resolveImportRow(preview.id, {
          row_number: row.row_number,
          instrument_id: selected,
        });
      }
      if (!ticker.trim() || !name.trim()) {
        throw new Error("Enter both ticker and security name.");
      }
      const newInstrument: NewInstrumentInput = {
        ticker: ticker.trim().toUpperCase(),
        name: name.trim(),
        currency: currency.toUpperCase(),
        exchange: ticker.includes(".") ? ticker.split(".").pop() ?? "" : "",
        isin: row.isin ?? null,
        sector: sector || null,
        country: country || null,
        dividend_policy_flag: policy as NewInstrumentInput["dividend_policy_flag"],
        is_etf: false,
      };
      return api.resolveImportRow(preview.id, {
        row_number: row.row_number,
        new_instrument: newInstrument,
      });
    },
    onSuccess: (updated) => {
      onPreview(updated);
      toast.success("Row resolved", {
        description: "The mapping now applies to every matching row in this file.",
      });
      void queryClient.invalidateQueries({ queryKey: ["instruments"] });
      onOpenChange(false);
    },
    onError: (mutationError) => setError(errorMessage(mutationError)),
  });

  if (!row) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Resolve row {row.row_number}</DialogTitle>
        <DialogDescription>
          Match this security to an existing instrument, or create it. The choice becomes a saved
          alias for future imports.
        </DialogDescription>

        <div className="mt-5 rounded-xl border border-border bg-surface/70 px-3.5 py-2.5">
          <div className="text-[10px] uppercase tracking-[0.1em] text-muted-2">From file</div>
          <div className="mt-1 text-[12px] font-medium text-foreground">
            {row.name ?? "Unnamed security"}
            {row.isin ? <span className="ml-2 text-[10px] text-muted">{row.isin}</span> : null}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-full border border-border bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setMode("existing")}
            className={cn(
              "rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors",
              mode === "existing" ? "bg-card text-foreground shadow-sm" : "text-muted",
            )}
          >
            Existing instrument
          </button>
          <button
            type="button"
            onClick={() => setMode("new")}
            className={cn(
              "rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors",
              mode === "new" ? "bg-card text-foreground shadow-sm" : "text-muted",
            )}
          >
            Create new
          </button>
        </div>

        {mode === "existing" ? (
          <div className="mt-4">
            <Field label="Search instruments" htmlFor="resolve-search">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-2" />
                <Input
                  id="resolve-search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Ticker, name or ISIN"
                  className="pl-8.5"
                />
              </div>
            </Field>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
              {matches.data?.map((instrument) => (
                <button
                  key={instrument.id}
                  type="button"
                  onClick={() => {
                    setSelected(instrument.id);
                    setCurrency(instrument.currency);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors",
                    selected === instrument.id
                      ? "border-accent/25 bg-accent-soft"
                      : "border-transparent hover:bg-surface",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium text-foreground">
                      {instrument.ticker}
                    </span>
                    <span className="block truncate text-[10px] text-muted">
                      {instrument.name} · {instrument.isin ?? "no ISIN"}
                    </span>
                  </span>
                  <span className="text-[10px] text-muted-2">{instrument.currency}</span>
                </button>
              ))}
              {!matches.isPending && search.length >= 2 && !matches.data?.length ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-[11px] text-muted">
                  No local match. Create the instrument instead.
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ticker" htmlFor="resolve-ticker">
                <Input
                  id="resolve-ticker"
                  value={ticker}
                  onChange={(event) => setTicker(event.target.value.toUpperCase())}
                  placeholder="NEW.OL"
                />
              </Field>
              <Field label="Currency" htmlFor="resolve-currency">
                <Input
                  id="resolve-currency"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
                />
              </Field>
            </div>
            <Field label="Security name" htmlFor="resolve-name">
              <Input
                id="resolve-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Company or fund name"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sector (optional)" htmlFor="resolve-sector">
                <Input
                  id="resolve-sector"
                  value={sector}
                  onChange={(event) => setSector(event.target.value)}
                  placeholder="e.g. Industrials"
                />
              </Field>
              <Field label="Country (optional)" htmlFor="resolve-country">
                <Input
                  id="resolve-country"
                  value={country}
                  onChange={(event) => setCountry(event.target.value)}
                  placeholder="e.g. Norway"
                />
              </Field>
            </div>
            <Field label="Dividend policy" htmlFor="resolve-policy">
              <Select
                id="resolve-policy"
                value={policy}
                onChange={(event) => setPolicy(event.target.value)}
              >
                <option value="UNKNOWN">Not yet known</option>
                <option value="REGULAR">Regular</option>
                <option value="VARIABLE">Variable</option>
                <option value="SPECIAL">Special dividends</option>
                <option value="MIXED">Mixed</option>
              </Select>
            </Field>
          </div>
        )}

        {error ? (
          <p className="mt-3 rounded-xl border border-danger/20 bg-danger-soft px-3 py-2 text-[11px] text-danger">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
            Resolve &amp; update
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
