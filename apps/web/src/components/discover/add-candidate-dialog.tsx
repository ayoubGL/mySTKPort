"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";

const sectors = [
  "Energy",
  "Financials",
  "Consumer Staples",
  "Health Care",
  "Industrials",
  "Materials",
  "Information Technology",
  "Communication Services",
  "Utilities",
  "Real Estate",
];

export function AddCandidateDialog({ trigger }: { trigger?: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("NOK");
  const [sector, setSector] = useState("Consumer Staples");
  const [country, setCountry] = useState("Norway");
  const [policy, setPolicy] = useState("UNKNOWN");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      api.addWatchlist({
        ticker: ticker.trim().toUpperCase(),
        name: name.trim() || null,
        currency: currency.toUpperCase(),
        sector: sector || null,
        country: country || null,
        dividend_policy_flag: policy,
        note: note.trim() || null,
        target_sector: sector || null,
      }),
    onSuccess: (candidate) => {
      toast.success(`${candidate.ticker} added to the watchlist`, {
        description:
          candidate.health_status === "INSUFFICIENT_DATA"
            ? "Refresh market data to build its health score."
            : "It is now available for comparison and what-if scenarios.",
      });
      void queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      setOpen(false);
      setTicker("");
      setName("");
      setNote("");
    },
    onError: (mutationError) => setError(errorMessage(mutationError)),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> Add candidate
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogTitle>Add a watchlist candidate</DialogTitle>
        <DialogDescription>
          Add a security you want to study. Health and market data appear after a refresh; the
          app never treats watchlist membership as a recommendation.
        </DialogDescription>
        <form
          className="mt-5 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            mutation.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ticker" htmlFor="candidate-ticker" hint="Include exchange suffix.">
              <Input
                id="candidate-ticker"
                value={ticker}
                onChange={(event) => setTicker(event.target.value.toUpperCase())}
                placeholder="ORK.OL"
                required
              />
            </Field>
            <Field label="Currency" htmlFor="candidate-currency">
              <Input
                id="candidate-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
                maxLength={3}
              />
            </Field>
          </div>
          <Field
            label="Security name"
            htmlFor="candidate-name"
            hint="Required only if this ticker is not already known locally."
          >
            <Input
              id="candidate-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Orkla ASA"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sector" htmlFor="candidate-sector">
              <Select
                id="candidate-sector"
                value={sector}
                onChange={(event) => setSector(event.target.value)}
              >
                {sectors.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Country" htmlFor="candidate-country">
              <Input
                id="candidate-country"
                value={country}
                onChange={(event) => setCountry(event.target.value)}
              />
            </Field>
          </div>
          <Field label="Dividend policy" htmlFor="candidate-policy">
            <Select
              id="candidate-policy"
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
          <Field label="Why are you watching it?" htmlFor="candidate-note">
            <Textarea
              id="candidate-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Fills materials exposure; check cyclical cash coverage."
              className="min-h-20"
            />
          </Field>
          {error ? (
            <div className="rounded-xl border border-danger/20 bg-danger-soft px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
              Add candidate
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
