"use client";

import { useQuery } from "@tanstack/react-query";
import { Bookmark, LoaderCircle, Save, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { ImportPreview } from "@/lib/api";
import { cn } from "@/lib/utils";

const fields = [
  { key: "trade_date", label: "Trade date", required: true },
  { key: "type", label: "Transaction type", required: true },
  { key: "isin", label: "ISIN", required: false },
  { key: "ticker", label: "Ticker", required: false },
  { key: "name", label: "Security name", required: false },
  { key: "quantity", label: "Quantity", required: false },
  { key: "price", label: "Price", required: false },
  { key: "total", label: "Gross amount", required: false },
  { key: "currency", label: "Currency", required: false },
  { key: "fee", label: "Fees", required: false },
  { key: "fx_rate", label: "FX rate", required: false },
  { key: "tax_withheld", label: "Withholding tax", required: false },
  { key: "external_ref", label: "Broker reference", required: false },
  { key: "pay_date", label: "Payment date", required: false },
  { key: "notes", label: "Description", required: false },
];

const dateFormats = [
  { value: "%Y-%m-%d", label: "yyyy-mm-dd" },
  { value: "%d.%m.%Y", label: "dd.mm.yyyy" },
  { value: "%d/%m/%Y", label: "dd/mm/yyyy" },
  { value: "%d-%m-%Y", label: "dd-mm-yyyy" },
  { value: "%Y/%m/%d", label: "yyyy/mm/dd" },
  { value: "%m/%d/%Y", label: "mm/dd/yyyy" },
  { value: "%Y%m%d", label: "yyyymmdd" },
  { value: "%Y-%m-%d %H:%M:%S", label: "yyyy-mm-dd hh:mm:ss" },
  { value: "%d.%m.%Y %H:%M", label: "dd.mm.yyyy hh:mm" },
];

export function MappingPanel({
  preview,
  onRemap,
  remapping,
  disabled,
}: {
  preview: ImportPreview;
  onRemap: (
    mapping: Record<string, string | null>,
    detection: { decimal_separator?: "." | "," | null; date_format?: string | null },
    saveName?: string,
  ) => void;
  remapping: boolean;
  disabled?: boolean;
}) {
  const [mapping, setMapping] = useState<Record<string, string | null>>({ ...preview.mapping });
  const [decimal, setDecimal] = useState<"." | ",">(
    preview.detection.decimal_separator === "," ? "," : ".",
  );
  const [dateFormat, setDateFormat] = useState(preview.detection.date_format);
  const [saveName, setSaveName] = useState("");
  const [profileId, setProfileId] = useState("");
  const profiles = useQuery({
    queryKey: ["import-profiles"],
    queryFn: api.importProfiles,
    staleTime: 30_000,
  });

  useEffect(() => {
    setMapping({ ...preview.mapping });
    setDecimal(preview.detection.decimal_separator === "," ? "," : ".");
    setDateFormat(preview.detection.date_format);
  }, [preview.id, preview.mapping, preview.detection.date_format, preview.detection.decimal_separator]);

  const apply = (extra?: { saveName?: string }) => {
    onRemap(
      mapping,
      { decimal_separator: decimal, date_format: dateFormat },
      extra?.saveName,
    );
  };

  const applyProfile = () => {
    const profile = profiles.data?.find((item) => String(item.id) === profileId);
    if (!profile) return;
    const config = profile.config as {
      mapping?: Record<string, string | null>;
      decimal_separator?: "." | "," | null;
      date_format?: string | null;
    };
    const currentColumns = new Set(preview.columns.map((column) => column.key));
    const next: Record<string, string | null> = {};
    for (const [key, value] of Object.entries(config.mapping ?? {})) {
      if (value && currentColumns.has(value)) next[key] = value;
    }
    setMapping(next);
    if (config.decimal_separator) setDecimal(config.decimal_separator);
    if (config.date_format) setDateFormat(config.date_format);
    onRemap(next, {
      decimal_separator: config.decimal_separator,
      date_format: config.date_format,
    });
    toast.success("Saved mapping applied");
  };

  const detectionChips: { label: string; value: string }[] = [
    { label: "Format", value: preview.detection.format },
    { label: "Encoding", value: preview.detection.encoding },
    {
      label: "Delimiter",
      value:
        preview.detection.delimiter === "\t"
          ? "Tab"
          : preview.detection.delimiter ?? "—",
    },
    { label: "Header row", value: String(preview.detection.header_row + 1) },
    { label: "Dates", value: preview.detection.date_format_label },
    { label: "Decimals", value: preview.detection.decimal_separator },
  ];

  return (
    <section className={cn("rounded-card border border-border bg-card shadow-soft", disabled && "opacity-70")}>
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
              Column mapping
            </h2>
            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-muted">
              Step 2
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            Confirm how the file maps to transactions. Nothing is committed yet.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {detectionChips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface/70 px-2 py-1 text-[9px] text-muted"
            >
              <span className="text-muted-2">{chip.label}</span>
              <span className="font-medium text-foreground-soft">{chip.value}</span>
            </span>
          ))}
        </div>
      </div>

      {profiles.data?.length ? (
        <div className="flex flex-col gap-2 border-b border-border bg-surface/40 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2 text-[10.5px] text-muted">
            <Bookmark className="size-3.5" />
            Saved mappings
          </div>
          <Select
            value={profileId}
            onChange={(event) => setProfileId(event.target.value)}
            className="h-8 w-full text-[11px] sm:w-64"
            aria-label="Saved mapping profile"
          >
            <option value="">Choose a saved profile</option>
            {profiles.data.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!profileId || disabled}
            onClick={applyProfile}
          >
            Apply mapping
          </Button>
        </div>
      ) : null}

      <div className="grid gap-x-6 gap-y-3 px-5 py-5 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
        {fields.map((field) => (
          <div key={field.key}>
            <label
              htmlFor={`map-${field.key}`}
              className="flex items-center gap-1 text-[10px] font-medium text-foreground-soft"
            >
              {field.label}
              {field.required ? <span className="text-accent">*</span> : null}
            </label>
            <Select
              id={`map-${field.key}`}
              value={mapping[field.key] ?? ""}
              onChange={(event) =>
                setMapping((current) => ({
                  ...current,
                  [field.key]: event.target.value || null,
                }))
              }
              className="mt-1 h-8.5 text-[11.5px]"
              disabled={disabled}
            >
              <option value="">Not mapped</option>
              {preview.columns.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="decimal" className="mb-1 block text-[10px] font-medium text-muted">
              Decimal separator
            </label>
            <Select
              id="decimal"
              value={decimal}
              onChange={(event) => setDecimal(event.target.value as "." | ",")}
              className="h-8.5 w-28 text-[11.5px]"
              disabled={disabled}
            >
              <option value=",">Comma ,</option>
              <option value=".">Dot .</option>
            </Select>
          </div>
          <div>
            <label htmlFor="date-format" className="mb-1 block text-[10px] font-medium text-muted">
              Date format
            </label>
            <Select
              id="date-format"
              value={dateFormat}
              onChange={(event) => setDateFormat(event.target.value)}
              className="h-8.5 w-44 text-[11.5px]"
              disabled={disabled}
            >
              {dateFormats.map((format) => (
                <option key={format.value} value={format.value}>
                  {format.label}
                </option>
              ))}
            </Select>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => apply()}
            disabled={remapping || disabled}
            className="mb-0.5"
          >
            {remapping ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}
            Update preview
          </Button>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label htmlFor="save-profile" className="mb-1 block text-[10px] font-medium text-muted">
              Reuse this mapping later
            </label>
            <Input
              id="save-profile"
              value={saveName}
              onChange={(event) => setSaveName(event.target.value)}
              placeholder="Profile name"
              className="h-8.5 w-40 text-[11.5px]"
              disabled={disabled}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!saveName.trim() || remapping || disabled}
            onClick={() => {
              apply({ saveName: saveName.trim() });
              setSaveName("");
            }}
            className="mb-0.5"
          >
            <Save /> Save
          </Button>
        </div>
      </div>
    </section>
  );
}
