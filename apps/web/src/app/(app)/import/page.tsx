"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileUp,
  FlaskConical,
  LoaderCircle,
  PartyPopper,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FadeIn } from "@/components/common/fade-in";
import { ImportHistory } from "@/components/import/import-history";
import { MappingPanel } from "@/components/import/mapping-panel";
import { NordnetImport } from "@/components/import/nordnet-import";
import { ImportPreviewTable } from "@/components/import/preview-table";
import { ResolveDialog } from "@/components/import/resolve-dialog";
import { UploadZone } from "@/components/import/upload-zone";
import { AddTransactionDialog } from "@/components/portfolio/manual-transaction-dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useAccounts, useSettings } from "@/hooks/use-app-data";
import { api, errorMessage } from "@/lib/api";
import type { ImportCommit, ImportPreview, ImportRow, NordnetPreview } from "@/lib/api";
import { formatDate } from "@/lib/utils";

export default function ImportPage() {
  const accounts = useAccounts();
  const settings = useSettings();
  const queryClient = useQueryClient();
  const [accountId, setAccountId] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [resolveRow, setResolveRow] = useState<ImportRow | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [commit, setCommit] = useState<ImportCommit | null>(null);
  const [remapError, setRemapError] = useState<string | null>(null);
  const [nordnet, setNordnet] = useState<{ file: File; preview: NordnetPreview } | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!accountId && accounts.data?.length) {
      const preferred =
        accounts.data.find((account) => account.id === settings.data?.active_account_id) ??
        accounts.data[0];
      if (preferred) setAccountId(String(preferred.id));
    }
  }, [accountId, accounts.data, settings.data?.active_account_id]);

  const upload = useMutation({
    mutationFn: (file: File) => api.previewImport(file, Number(accountId)),
    onSuccess: (result) => {
      setPreview(result);
      setCommit(null);
      setUploadError(null);
    },
    onError: (error) => setUploadError(errorMessage(error)),
  });

  const remap = useMutation({
    mutationFn: ({
      mapping,
      detection,
      saveName,
    }: {
      mapping: Record<string, string | null>;
      detection: { decimal_separator?: "." | "," | null; date_format?: string | null };
      saveName?: string;
    }) =>
      api.remapImport(preview!.id, {
        mapping,
        decimal_separator: detection.decimal_separator ?? null,
        date_format: detection.date_format ?? null,
        save_profile_name: saveName || null,
      }),
    onSuccess: (result) => {
      setPreview(result);
      setRemapError(null);
      void queryClient.invalidateQueries({ queryKey: ["import-profiles"] });
    },
    onError: (error) => setRemapError(errorMessage(error)),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      api.commitImport(preview!.id, {
        account_id: accountId ? Number(accountId) : undefined,
      }),
    onSuccess: (result) => {
      setCommit(result);
      toast.success("Import committed", { description: result.message });
      void queryClient.invalidateQueries({ queryKey: ["imports"] });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["dividends"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["holding"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const reset = () => {
    setNordnet(null);
    setPreview(null);
    setCommit(null);
    setUploadError(null);
    setResolveRow(null);
  };

  const handleFile = async (file: File) => {
    setUploadError(null);
    // Nordnet's transactions export gets a dedicated, verified import.
    if (/\.(csv|txt)$/i.test(file.name) && file.size <= 8 * 1024 * 1024) {
      setChecking(true);
      try {
        const result = await api.nordnetPreview(file);
        setNordnet({ file, preview: result });
        return;
      } catch (error) {
        const message = errorMessage(error);
        if (!/nordnet/i.test(message)) {
          setUploadError(message);
          return;
        }
      } finally {
        setChecking(false);
      }
    }
    if (!accountId) {
      setUploadError("Choose an account before uploading.");
      return;
    }
    if (!/\.(csv|txt|xlsx|xlsm|pdf)$/i.test(file.name)) {
      setUploadError("Upload a CSV, TXT, XLSX or PDF file.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setUploadError("Files are limited to 8 MB.");
      return;
    }
    upload.mutate(file);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Import"
        title="Bring your portfolio in."
        description="Drop your Nordnet export and it is checked against Nordnet’s own cash and holdings before anything is saved. Other files get a careful, mapped import."
        actions={
          <>
            <AddTransactionDialog
              trigger={
                <Button variant="secondary">
                  <FileUp /> Add manually
                </Button>
              }
            />
          </>
        }
      />

      {!accounts.isPending && !accounts.data?.length ? (
        <div className="surface-card mt-7 px-6 py-14 text-center">
          <h2 className="font-display text-foreground text-[26px] tracking-[-0.02em]">
            Create an account first
          </h2>
          <p className="text-muted mx-auto mt-2 max-w-md text-[13px] leading-relaxed">
            Imports must belong to an ASK or regular share account. The guided setup takes under
            three minutes.
          </p>
          <Button asChild className="mt-5">
            <Link href="/onboarding">Open guided setup</Link>
          </Button>
        </div>
      ) : nordnet ? (
        <div className="mt-7">
          <NordnetImport file={nordnet.file} preview={nordnet.preview} onCancel={reset} />
        </div>
      ) : commit ? (
        <CommitSuccess commit={commit} onStartOver={reset} />
      ) : !preview ? (
        <div className="mt-7 space-y-3">
          <div className="border-border bg-card shadow-soft flex flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-foreground text-[11.5px] font-medium">Import into</div>
              <p className="text-muted mt-0.5 text-[10px]">
                ASK and regular accounts have different tax treatment. Choose deliberately.
              </p>
            </div>
            <Select
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              className="h-9 w-full text-[12px] sm:w-72"
              aria-label="Import destination account"
            >
              <option value="">Choose account</option>
              {accounts.data?.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.type}
                </option>
              ))}
            </Select>
          </div>
          <UploadZone
            onFile={(file) => void handleFile(file)}
            busy={upload.isPending || checking}
            error={uploadError}
            disabled={!accountId}
          />
          <div className="grid gap-3 lg:grid-cols-3">
            <InfoStep
              number="01"
              title="Nordnet in one drop"
              body="Nordnet → Transaksjoner og notater → Eksporter. Drop the file here: it's checked against Nordnet's own balance and holdings before anything is saved."
            />
            <InfoStep
              number="02"
              title="Map visually"
              body="Confirm each field against a preview. Save the mapping once and reuse it for future exports."
            />
            <InfoStep
              number="03"
              title="Every month, same file"
              body="Export the full history each time. Rows you imported before are recognised and skipped; undo any import from Import history."
            />
          </div>
          <div className="border-info/15 bg-info-soft/45 text-foreground-soft flex items-start gap-2 rounded-2xl border px-4 py-3 text-[10.5px] leading-relaxed">
            <ShieldCheck className="text-info mt-0.5 size-3.5 shrink-0" />
            <p>
              Files are parsed locally. Formulas in spreadsheets are never executed. Use an
              unmodified broker export where possible; re-saving CSV in a spreadsheet can change
              dates and decimal marks.
            </p>
          </div>
          <ImportHistory />
          <div className="border-border text-muted rounded-2xl border border-dashed px-4 py-3 text-[10.5px] leading-relaxed">
            Need to add a single holding instead? Use <strong>Add manually</strong>; manual entries
            rebuild positions exactly like imports.
          </div>
        </div>
      ) : (
        <div className="mt-7 space-y-3">
          <FadeIn>
            <div className="rounded-card border-border bg-card shadow-soft overflow-hidden border">
              <div className="bg-sidebar text-sidebar-foreground flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#a8e6c9]">
                    <FileUp className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-[14px] font-semibold">{preview.filename}</h2>
                      {preview.suggested_profile ? (
                        <span className="hidden shrink-0 items-center gap-1 rounded-full border border-[#d7bf8d]/20 bg-[#d7bf8d]/10 px-2 py-0.5 text-[8.5px] tracking-[0.08em] text-[#e5d0a3] uppercase sm:inline-flex">
                          <FlaskConical className="size-2.5" /> Nordnet-like
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sidebar-muted mt-1 text-[10px]">
                      {preview.total_rows} rows ·{" "}
                      {formatDate(preview.uploaded_at, { year: "numeric" })} · parsed locally
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[10px]">
                    <span className="text-[#a8e6c9]">{preview.summary.new} new</span>
                    {preview.summary.duplicates ? (
                      <span className="text-sidebar-muted">
                        {preview.summary.duplicates} duplicate
                      </span>
                    ) : null}
                    {preview.summary.needs_review ? (
                      <span className="text-[#e8b083]">{preview.summary.needs_review} review</span>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={reset}
                    className="text-sidebar-muted hover:text-sidebar-fg hover:bg-white/10"
                  >
                    <RotateCcw className="size-3" /> Start over
                  </Button>
                </div>
              </div>

              {remapError ? (
                <div className="border-danger/15 bg-danger-soft text-danger border-b px-5 py-2.5 text-[11px] sm:px-6">
                  {remapError}
                </div>
              ) : null}
              {preview.warnings.length ? (
                <div className="border-watch/10 bg-watch-soft/30 space-y-1.5 border-b px-5 py-3 sm:px-6">
                  {preview.warnings.map((warning) => (
                    <div
                      key={warning}
                      className="text-foreground-soft flex items-start gap-2 text-[10.5px] leading-relaxed"
                    >
                      <AlertTriangle className="text-watch mt-0.5 size-3 shrink-0" />
                      <span>{warning}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {preview.required_missing.length ? (
                <div className="border-danger/15 bg-danger-soft/60 text-danger border-b px-5 py-2.5 text-[11px] sm:px-6">
                  {preview.required_missing.join(" ")}
                </div>
              ) : null}
            </div>
          </FadeIn>

          <MappingPanel
            preview={preview}
            onRemap={(mapping, detection, saveName) =>
              remap.mutate({ mapping, detection, saveName })
            }
            remapping={remap.isPending}
            disabled={commitMutation.isPending}
          />

          <ImportPreviewTable preview={preview} onResolve={setResolveRow} />

          <div className="rounded-card border-border bg-card/95 shadow-float sticky bottom-20 z-20 flex flex-col gap-3 border px-4 py-3.5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:px-5 lg:bottom-4">
            <div className="flex items-start gap-2.5">
              <span
                className={
                  preview.can_commit
                    ? "bg-healthy-soft text-healthy mt-0.5 flex size-6 items-center justify-center rounded-full"
                    : "bg-watch-soft text-watch mt-0.5 flex size-6 items-center justify-center rounded-full"
                }
              >
                {preview.can_commit ? (
                  <CheckCircle2 className="size-3.5" />
                ) : (
                  <AlertTriangle className="size-3.5" />
                )}
              </span>
              <div>
                <p className="text-foreground text-[11.5px] font-medium">
                  {preview.can_commit
                    ? `Ready to import ${preview.summary.new} transaction${preview.summary.new === 1 ? "" : "s"}`
                    : "Resolve highlighted rows before committing"}
                </p>
                <p className="text-muted mt-0.5 text-[10px]">
                  {preview.summary.duplicates
                    ? `${preview.summary.duplicates} duplicate(s) will be skipped. `
                    : ""}
                  Positions and an event snapshot are rebuilt after commit.
                </p>
              </div>
            </div>
            <Button
              size="lg"
              disabled={!preview.can_commit || commitMutation.isPending}
              onClick={() => commitMutation.mutate()}
            >
              {commitMutation.isPending ? <LoaderCircle className="animate-spin" /> : <FileUp />}
              Commit import
              <ArrowRight />
            </Button>
          </div>

          <ResolveDialog
            open={Boolean(resolveRow)}
            onOpenChange={(open) => !open && setResolveRow(null)}
            preview={preview}
            row={resolveRow}
            onPreview={setPreview}
          />
          <ImportHistory />
        </div>
      )}
    </div>
  );
}

function InfoStep({ number, title, body }: { number: string; title: string; body: string }) {
  return (
    <div className="rounded-card border-border bg-card shadow-soft border p-4.5 sm:p-5">
      <div className="font-display text-accent/55 text-[26px] italic">{number}</div>
      <h3 className="text-foreground mt-2 text-[12.5px] font-semibold">{title}</h3>
      <p className="text-muted mt-1.5 text-[10.5px] leading-relaxed">{body}</p>
    </div>
  );
}

function CommitSuccess({ commit, onStartOver }: { commit: ImportCommit; onStartOver: () => void }) {
  return (
    <FadeIn className="mt-8">
      <div className="surface-card relative overflow-hidden px-6 py-12 text-center sm:px-10">
        <div className="bg-accent-soft/60 pointer-events-none absolute top-0 left-1/2 size-80 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl" />
        <div className="border-healthy/15 bg-healthy-soft text-healthy relative mx-auto flex size-14 items-center justify-center rounded-2xl border">
          <PartyPopper className="size-6" />
        </div>
        <h2 className="font-display text-foreground relative mt-5 text-[30px] tracking-[-0.02em]">
          Import complete.
        </h2>
        <p className="text-muted relative mt-2 text-[13px]">{commit.message}</p>
        <div className="relative mx-auto mt-6 grid max-w-md grid-cols-3 gap-2">
          {[
            ["Imported", commit.imported],
            ["Duplicates", commit.duplicates_skipped],
            ["Skipped", commit.invalid_skipped],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="border-border bg-surface rounded-xl border px-3 py-3"
            >
              <div className="numeric text-foreground text-[20px] font-semibold">{value}</div>
              <div className="text-muted-2 mt-0.5 text-[9px] tracking-[0.1em] uppercase">
                {label}
              </div>
            </div>
          ))}
        </div>
        {commit.warnings.length ? (
          <div className="text-watch relative mx-auto mt-4 max-w-lg text-left text-[10.5px]">
            {commit.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
        <div className="relative mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href="/portfolio">
              View portfolio <ArrowRight />
            </Link>
          </Button>
          <Button variant="secondary" onClick={onStartOver}>
            Import another file
          </Button>
        </div>
        <p className="text-muted-2 relative mt-5 text-[10px]">
          Nothing was sent off this machine. You can undo this batch in Import history.
        </p>
      </div>
      <div className="mt-3">
        <ImportHistory />
      </div>
    </FadeIn>
  );
}
