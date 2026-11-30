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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useAccounts, useSettings } from "@/hooks/use-app-data";
import { api, errorMessage } from "@/lib/api";

const types = [
  { value: "BUY", label: "Buy" },
  { value: "SELL", label: "Sell" },
  { value: "DIVIDEND", label: "Dividend" },
  { value: "DEPOSIT", label: "Deposit" },
  { value: "WITHDRAWAL", label: "Withdrawal" },
  { value: "FEE", label: "Fee" },
  { value: "SPLIT", label: "Share split" },
] as const;

type TransactionType = (typeof types)[number]["value"];
type _InstrumentType = "BUY" | "SELL" | "DIVIDEND" | "SPLIT";

const instrumentTypes = new Set<TransactionType>(["BUY", "SELL", "DIVIDEND", "SPLIT"]);
const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
};

export function AddTransactionDialog({
  trigger,
  defaultTicker,
  defaultType = "BUY",
}: {
  trigger?: React.ReactNode;
  defaultTicker?: string;
  defaultType?: TransactionType;
}) {
  const queryClient = useQueryClient();
  const accounts = useAccounts();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TransactionType>(defaultType);
  const [accountId, setAccountId] = useState<string>("");
  const [tradeDate, setTradeDate] = useState(today());
  const [ticker, setTicker] = useState(defaultTicker ?? "");
  const [instrumentName, setInstrumentName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState("NOK");
  const [fee, setFee] = useState("0");
  const [tax, setTax] = useState("0");
  const [fxRate, setFxRate] = useState("");
  const [notes, setNotes] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId && accounts.data?.length) {
      const preferred =
        accounts.data.find((account) => account.id === settings.data?.active_account_id) ??
        accounts.data[0];
      if (preferred) setAccountId(String(preferred.id));
    }
  }, [accountId, accounts.data, settings.data?.active_account_id]);

  useEffect(() => {
    if (defaultTicker) setTicker(defaultTicker);
  }, [defaultTicker]);

  useEffect(() => {
    if (!open) {
      setFormError(null);
      setShowSuggestions(false);
    }
  }, [open]);

  const searchQuery = useQuery({
    queryKey: ["instrument-search", ticker],
    queryFn: () => api.searchInstruments(ticker),
    enabled: open && ticker.trim().length >= 2 && showSuggestions,
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!accountId) throw new Error("Select an account first.");
      if (!tradeDate) throw new Error("Choose a trade date.");
      const payload: Record<string, unknown> = {
        account_id: Number(accountId),
        type,
        trade_date: tradeDate,
        currency: currency.toUpperCase(),
        fee: fee || "0",
        tax_withheld: tax || "0",
        notes: notes || null,
      };
      if (instrumentTypes.has(type)) {
        if (!ticker.trim()) throw new Error("Enter a ticker.");
        payload.instrument_ticker = ticker.trim().toUpperCase();
        payload.instrument_name = instrumentName || null;
        payload.instrument_currency = currency.toUpperCase();
      }
      if (quantity) payload.quantity = quantity;
      if (price) payload.price = price;
      if (total) payload.total = total;
      if (fxRate) payload.fx_rate = fxRate;
      return api.createTransaction(payload);
    },
    onSuccess: (transaction) => {
      toast.success("Transaction added", {
        description: `${transaction.type} · ${transaction.ticker ?? "cash"} · ${
          transaction.total ?? ""
        } ${transaction.currency}`,
      });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["dividends"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["holding"] });
      setOpen(false);
      setQuantity("");
      setPrice("");
      setTotal("");
      setNotes("");
      setInstrumentName("");
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const needsInstrument = instrumentTypes.has(type);
  const needsTradeNumbers = type === "BUY" || type === "SELL";
  const needsQuantity = needsTradeNumbers || type === "SPLIT";
  const needsCurrency = type !== "DEPOSIT" && type !== "WITHDRAWAL";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> Add transaction
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogTitle>Add a transaction</DialogTitle>
        <DialogDescription>
          Manual entries are equal to imports and rebuild your positions and history.
        </DialogDescription>

        <form
          className="mt-6 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setFormError(null);
            mutation.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Account" htmlFor="tx-account">
              <Select
                id="tx-account"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                required
              >
                <option value="">Select account</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Type" htmlFor="tx-type">
              <Select
                id="tx-type"
                value={type}
                onChange={(event) => setType(event.target.value as TransactionType)}
              >
                {types.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {needsInstrument ? (
            <div className="relative">
              <Field
                label="Ticker"
                htmlFor="tx-ticker"
                hint={
                  instrumentName
                    ? `Will match ${instrumentName} or create it if new.`
                    : "Include the exchange suffix, for example EQNR.OL."
                }
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-2" />
                  <Input
                    id="tx-ticker"
                    value={ticker}
                    onChange={(event) => {
                      setTicker(event.target.value.toUpperCase());
                      setInstrumentName("");
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
                    placeholder="EQNR.OL"
                    className="pl-8.5"
                    autoComplete="off"
                    required
                  />
                </div>
              </Field>
              {showSuggestions && searchQuery.data?.length ? (
                <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-border bg-card shadow-float">
                  {searchQuery.data.slice(0, 6).map((instrument) => (
                    <button
                      key={instrument.id}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setTicker(instrument.ticker);
                        setInstrumentName(instrument.name);
                        setCurrency(instrument.currency);
                        setShowSuggestions(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-accent-soft"
                    >
                      <span className="min-w-0">
                        <span className="block text-[12px] font-medium text-foreground">
                          {instrument.ticker}
                        </span>
                        <span className="block truncate text-[10px] text-muted">{instrument.name}</span>
                      </span>
                      <span className="text-[10px] text-muted-2">{instrument.currency}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              <Field label="Security name (optional for a new ticker)" htmlFor="tx-name">
                <Input
                  id="tx-name"
                  value={instrumentName}
                  onChange={(event) => setInstrumentName(event.target.value)}
                  placeholder="e.g. Equinor ASA"
                />
              </Field>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={type === "SPLIT" ? "Added shares" : "Quantity"} htmlFor="tx-quantity">
              <Input
                id="tx-quantity"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder={needsQuantity ? "0" : "Optional"}
                required={needsQuantity}
              />
            </Field>
            {needsTradeNumbers || type === "DIVIDEND" ? (
              <Field label="Price per share" htmlFor="tx-price">
                <Input
                  id="tx-price"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  placeholder="Optional"
                />
              </Field>
            ) : null}
            <Field
              label={type === "DIVIDEND" ? "Gross dividend" : "Total amount"}
              htmlFor="tx-total"
            >
              <Input
                id="tx-total"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={total}
                onChange={(event) => setTotal(event.target.value)}
                placeholder={needsTradeNumbers ? "Optional" : "0.00"}
                required={!needsTradeNumbers && type !== "SPLIT"}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Trade date" htmlFor="tx-date">
              <Input
                id="tx-date"
                type="date"
                value={tradeDate}
                onChange={(event) => setTradeDate(event.target.value)}
                required
              />
            </Field>
            {needsCurrency ? (
              <Field label="Currency" htmlFor="tx-currency">
                <Input
                  id="tx-currency"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
                  maxLength={3}
                  required
                />
              </Field>
            ) : null}
            <Field label={type === "DIVIDEND" ? "Withholding tax" : "Fee (NOK)"} htmlFor="tx-fee">
              <Input
                id="tx-fee"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={type === "DIVIDEND" ? tax : fee}
                onChange={(event) =>
                  type === "DIVIDEND"
                    ? setTax(event.target.value)
                    : setFee(event.target.value)
                }
              />
            </Field>
          </div>

          {needsCurrency && currency !== "NOK" ? (
            <Field
              label="FX rate to NOK"
              htmlFor="tx-fx"
              hint="Optional if a cached Norges Bank rate exists for the trade date."
            >
              <Input
                id="tx-fx"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={fxRate}
                onChange={(event) => setFxRate(event.target.value)}
                placeholder="e.g. 9.86"
              />
            </Field>
          ) : null}

          <Field label="Notes (optional)" htmlFor="tx-notes">
            <Textarea
              id="tx-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Why this transaction?"
              className="min-h-20"
            />
          </Field>

          {formError ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-[12px] text-danger"
            >
              {formError}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending || accounts.isPending}>
              {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
              Add transaction
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
