"use client";

import { FileSpreadsheet, FileUp, LoaderCircle, Shield } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function UploadZone({
  onFile,
  busy,
  error,
  disabled,
}: {
  onFile: (file: File) => void;
  busy: boolean;
  error?: string | null;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!/\.(csv|txt|xlsx|xlsm)$/i.test(file.name)) {
      onFile(file);
      return;
    }
    onFile(file);
  };

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy && !disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!busy && !disabled) choose(event.dataTransfer.files[0]);
        }}
        className={cn(
          "relative overflow-hidden rounded-card border border-dashed px-6 py-12 text-center transition-colors sm:px-10 sm:py-16",
          dragging
            ? "border-accent bg-accent-soft/70"
            : "border-border-strong bg-card hover:border-accent/35 hover:bg-accent-soft/25",
          (busy || disabled) && "pointer-events-none opacity-70",
        )}
      >
        <div className="pointer-events-none absolute left-1/2 top-0 size-56 -translate-x-1/2 -translate-y-1/2 rounded-full border border-accent/[0.06]" />
        <div className="relative mx-auto flex size-14 items-center justify-center rounded-2xl border border-accent/15 bg-accent-soft text-accent shadow-sm">
          {busy ? (
            <LoaderCircle className="size-6 animate-spin" />
          ) : dragging ? (
            <FileSpreadsheet className="size-6" />
          ) : (
            <FileUp className="size-6" />
          )}
        </div>
        <h2 className="relative mt-5 text-[17px] font-semibold tracking-[-0.025em] text-foreground">
          {busy ? "Reading your file…" : dragging ? "Drop it here" : "Drop a broker export"}
        </h2>
        <p className="relative mx-auto mt-2 max-w-md text-[12px] leading-relaxed text-muted">
          A transaction export or a holdings list (CSV, TXT, XLSX or PDF, up to 8 MB). Columns are
          matched for you, with AI help when headers are unfamiliar, and you see every row before
          anything is saved.
        </p>
        <div className="relative mt-5">
          <Button type="button" onClick={() => inputRef.current?.click()} disabled={busy || disabled}>
            <FileUp />
            Choose a file
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.txt,.xlsx,.xlsm,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(event) => choose(event.target.files?.[0])}
          />
        </div>
        <div className="relative mt-5 inline-flex items-center gap-1.5 text-[10px] text-muted-2">
          <Shield className="size-3" />
          Spreadsheets are parsed locally. PDFs, and headers we cannot match, go to your AI provider.
        </div>
      </div>
      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-[12px] text-danger"
        >
          {error}
        </div>
      ) : null}
    </div>
  );
}
