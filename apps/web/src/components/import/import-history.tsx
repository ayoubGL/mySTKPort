"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, History, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useImportBatches } from "@/hooks/use-app-data";
import { api, errorMessage } from "@/lib/api";
import type { ImportBatch } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const statusVariant = {
  COMMITTED: "healthy",
  PREVIEWED: "info",
  UNDONE: "neutral",
  FAILED: "danger",
} as const;

export function ImportHistory() {
  const batches = useImportBatches();
  const queryClient = useQueryClient();
  const [confirmBatch, setConfirmBatch] = useState<ImportBatch | null>(null);

  const undo = useMutation({
    mutationFn: (id: number) => api.undoImport(id),
    onSuccess: (result) => {
      toast.success("Import undone", { description: result.message });
      setConfirmBatch(null);
      void queryClient.invalidateQueries({ queryKey: ["imports"] });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["dividends"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <section className="rounded-card border border-border bg-card shadow-soft">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Import history
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">Every import can be reverted as a batch</p>
        </div>
        <History className="size-4 text-muted-2" />
      </div>
      {batches.isPending ? (
        <div className="px-6 py-8 text-center text-[11px] text-muted">Loading imports…</div>
      ) : batches.data?.length ? (
        <div className="divide-y divide-border">
          {batches.data.slice(0, 8).map((batch) => (
            <div
              key={batch.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {batch.format_detected === "Console demo seed" ? (
                    <FlaskConical className="size-3 shrink-0 text-gold" />
                  ) : null}
                  <span className="truncate text-[12px] font-medium text-foreground">
                    {batch.filename}
                  </span>
                  <Badge
                    variant={statusVariant[batch.status as keyof typeof statusVariant] ?? "neutral"}
                    className="text-[9px]"
                  >
                    {batch.status.toLowerCase()}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[10px] text-muted">
                  {formatDateTime(batch.imported_at ?? batch.created_at)} ·{" "}
                  {batch.imported_count} imported
                  {batch.skipped_count ? ` · ${batch.skipped_count} skipped` : ""}
                </p>
              </div>
              {batch.status === "COMMITTED" && batch.format_detected !== "Console demo seed" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted"
                  onClick={() => setConfirmBatch(batch)}
                >
                  <RotateCcw className="size-3" />
                  Undo
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="px-6 py-8 text-center text-[11px] text-muted">
          No imports yet. Your first preview will appear here once committed.
        </p>
      )}

      <Dialog open={Boolean(confirmBatch)} onOpenChange={(open) => !open && setConfirmBatch(null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>Undo this import?</DialogTitle>
          <DialogDescription>
            This removes every transaction and dividend record created by{" "}
            <span className="font-medium text-foreground-soft">{confirmBatch?.filename}</span> and
            rebuilds positions. Manual transactions and other imports are untouched.
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmBatch(null)}>
              Keep import
            </Button>
            <Button
              variant="danger"
              disabled={undo.isPending}
              onClick={() => confirmBatch && undo.mutate(confirmBatch.id)}
            >
              <RotateCcw />
              Undo import
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
