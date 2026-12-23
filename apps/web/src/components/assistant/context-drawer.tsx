"use client";

import {
  ChevronDown,
  Clipboard,
  Database,
  FileJson2,
  LockKeyhole,
  ScrollText,
  ShieldCheck,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { cn, formatDate } from "@/lib/utils";

type Snapshot = Record<string, unknown>;

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asRecord(value: unknown): Snapshot {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Snapshot)
    : {};
}

function text(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function Section({
  title,
  icon,
  children,
  defaultOpen = false,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-2xl border border-border bg-surface/45 open:bg-card"
    >
      <summary className="focus-ring flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 text-[12px] font-semibold text-foreground marker:hidden">
        <span className="text-muted [&_svg]:size-3.5">{icon}</span>
        <span>{title}</span>
        <ChevronDown className="ml-auto size-3.5 text-muted-2 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-4 py-3.5">{children}</div>
    </details>
  );
}

function Pre({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <pre
      className={cn(
        "max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-card/80 p-3 font-mono text-[10.5px] leading-relaxed text-foreground-soft",
        className,
      )}
    >
      {children}
    </pre>
  );
}

export function ContextDrawer({
  open,
  onOpenChange,
  snapshot,
  loading = false,
  preview = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: Snapshot | null;
  loading?: boolean;
  preview?: boolean;
}) {
  const [tab, setTab] = useState<"context" | "tools">("context");
  const facts = asArray<Snapshot>(snapshot?.pinned_facts);
  const messages = asArray<Snapshot>(snapshot?.messages_sent);
  const toolTraces = asArray<Snapshot>(snapshot?.tool_traces);
  const tools = asArray<Snapshot>(snapshot?.tool_definitions);
  const guard = asRecord(snapshot?.guard);
  const usage = asRecord(snapshot?.token_usage);

  async function copy() {
    if (!snapshot) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      toast.success("Context copied", {
        description: "The JSON contains no secrets or credentials.",
      });
    } catch {
      toast.error("Could not access the clipboard.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent layout="custom"
        showClose={false}
        className="left-auto right-0 top-0 flex h-dvh w-full max-w-[48rem] translate-x-0 translate-y-0 flex-col rounded-none border-y-0 border-r-0 p-0 sm:rounded-l-[28px] sm:border-l"
      >
        <header className="flex items-start gap-3 border-b border-border px-5 py-4 pr-14 sm:px-6">
          <div className="flex size-9 items-center justify-center rounded-xl border border-accent/15 bg-accent-soft text-accent">
            <Database className="size-4" />
          </div>
          <div className="min-w-0">
            <DialogTitle className="text-[16px]">
              {preview ? "Context that will be sent" : "Context used"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[11.5px]">
              {preview
                ? "Generated locally from your database. Nothing is sent until you press Ask."
                : "The exact local context and tool output for this answer. Secrets are excluded."}
            </DialogDescription>
          </div>
          <DialogClose className="focus-ring absolute right-4 top-4 rounded-full p-2 text-muted transition-colors hover:bg-foreground/5 hover:text-foreground">
            <X className="size-4" />
            <span className="sr-only">Close context drawer</span>
          </DialogClose>
        </header>

        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="size-5 animate-spin rounded-full border-2 border-border border-t-accent" />
            <p className="text-[12px] text-muted">Assembling your local context…</p>
          </div>
        ) : snapshot ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3 sm:px-6">
              <Segmented<"context" | "tools">
                value={tab}
                onChange={setTab}
                size="sm"
                options={[
                  { value: "context", label: "Context", icon: <ScrollText /> },
                  { value: "tools", label: "Tools & guard", icon: <ShieldCheck /> },
                ]}
              />
              <span className="ml-auto flex flex-wrap items-center gap-1.5">
                <Badge variant={preview ? "info" : "neutral"}>
                  {preview ? "Preview" : "Used"}
                </Badge>
                <Badge variant="neutral">
                  {Math.ceil(Number(snapshot.approx_input_chars ?? 0) / 4).toLocaleString("nb-NO")}{" "}
                  est. tokens
                </Badge>
                <Badge variant="neutral">prompt {String(snapshot.prompt_version ?? "—")}</Badge>
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-surface/55 px-3.5 py-2.5 text-[10.5px] text-muted">
                <span className="flex items-center gap-1.5">
                  <LockKeyhole className="size-3 text-accent" />
                  Local-only context
                </span>
                <span>
                  Model: <span className="font-medium text-foreground-soft">{String(snapshot.model ?? "—")}</span>
                </span>
                <span>
                  Built:{" "}
                  <span className="font-medium text-foreground-soft">
                    {snapshot.generated_at ? formatDate(String(snapshot.generated_at)) : "—"}
                  </span>
                </span>
                <Button variant="ghost" size="sm" className="ml-auto h-6 px-2 text-[10px]" onClick={copy}>
                  <Clipboard className="size-3" /> Copy JSON
                </Button>
              </div>

              {tab === "context" ? (
                <div className="space-y-2.5">
                  <Section title="Local context sent" icon={<ScrollText />} defaultOpen>
                    <Pre>{String(snapshot.dynamic_context ?? "No dynamic context.")}</Pre>
                  </Section>

                  <Section title={`Pinned facts (${facts.length})`} icon={<Database />}>
                    {facts.length ? (
                      <div className="space-y-2">
                        {facts.map((fact) => (
                          <div key={String(fact.key)} className="rounded-xl border border-border bg-card px-3 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                              {String(fact.key)}
                            </div>
                            <div className="mt-1 text-[11.5px] leading-relaxed text-foreground-soft">
                              {String(fact.value)}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-muted">No pinned facts yet.</p>
                    )}
                  </Section>

                  <Section title={`Messages in this request (${messages.length})`} icon={<FileJson2 />}>
                    <div className="space-y-2">
                      {messages.map((message, index) => (
                        <div key={`${message.role}-${index}`} className="rounded-xl border border-border bg-card px-3 py-2.5">
                          <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                            {String(message.role)}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-foreground-soft">
                            {text(message.content)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </Section>

                  <Section title="Latest stored snapshot" icon={<Database />}>
                    <Pre>{JSON.stringify(snapshot.latest_snapshot ?? null, null, 2)}</Pre>
                  </Section>

                  <Section title="Journal notes retrieved" icon={<ScrollText />}>
                    {asArray(snapshot.journal_notes).length ? (
                      <div className="space-y-2">
                        {asArray<Snapshot>(snapshot.journal_notes).map((note) => (
                          <div key={String(note.id)} className="rounded-xl border border-border bg-card px-3 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11.5px] font-semibold text-foreground">
                                {String(note.title)}
                              </span>
                              <span className="text-[9.5px] text-muted-2">
                                {formatDate(String(note.date))}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-5 text-[10.5px] leading-relaxed text-muted">
                              {String(note.body)}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-muted">No matching notes were attached.</p>
                    )}
                  </Section>

                  <Section title="Full system prompt" icon={<ScrollText />}>
                    <Pre className="max-h-96">{String(snapshot.system_prompt ?? "—")}</Pre>
                  </Section>

                  <Section title="Deliberately excluded" icon={<LockKeyhole />}>
                    <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted">
                      {asArray<string>(snapshot.excluded_from_context).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </Section>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <Section title="Numeric guard" icon={<ShieldCheck />} defaultOpen>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={Number(guard.masked ?? 0) > 0 ? "watch" : "healthy"}>
                        {Number(guard.masked ?? 0) > 0
                          ? `${guard.masked} number(s) withheld`
                          : "No unsupported numbers"}
                      </Badge>
                      {usage.guard_masked !== undefined ? (
                        <Badge variant="neutral">{String(usage.guard_masked)} masked</Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-muted">
                      Every numeric token is checked against tool results and trusted local
                      context before it reaches the browser. Unsupported tokens are replaced with
                      <span className="font-mono"> [unverified]</span>.
                    </p>
                    {asArray<Snapshot>(guard.violations).length ? (
                      <Pre className="mt-3 max-h-40">
                        {JSON.stringify(guard.violations, null, 2)}
                      </Pre>
                    ) : null}
                  </Section>

                  <Section
                    title={`Tool calls (${toolTraces.length})`}
                    icon={<Database />}
                    defaultOpen={toolTraces.length > 0}
                  >
                    {toolTraces.length ? (
                      <div className="space-y-2.5">
                        {toolTraces.map((trace) => (
                          <details
                            key={`${trace.id}-${trace.name}`}
                            className="rounded-xl border border-border bg-card"
                          >
                            <summary className="focus-ring flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[11.5px]">
                              <span className="font-mono text-[10.5px] text-foreground">{String(trace.name)}</span>
                              <Badge variant={trace.ok ? "healthy" : "danger"} className="ml-auto">
                                {trace.ok ? "ok" : "error"}
                              </Badge>
                              <ChevronDown className="size-3 text-muted-2" />
                            </summary>
                            <div className="space-y-2 border-t border-border px-3 py-3">
                              <div className="flex flex-wrap gap-2 text-[9.5px] text-muted">
                                <span>as of {trace.as_of ? formatDate(String(trace.as_of)) : "—"}</span>
                                <span>·</span>
                                <span>{String(trace.source ?? "local")}</span>
                              </div>
                              {trace.input &&
                              typeof trace.input === "object" &&
                              Object.keys(trace.input).length ? (
                                <Pre className="max-h-40">{JSON.stringify(trace.input, null, 2)}</Pre>
                              ) : null}
                              <Pre className="max-h-72">{String(trace.result_preview ?? "")}</Pre>
                            </div>
                          </details>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-muted">
                        No tool calls have been made yet. This is a preview.
                      </p>
                    )}
                  </Section>

                  <Section title={`Available tools (${tools.length})`} icon={<Database />}>
                    <div className="space-y-2">
                      {tools.map((tool) => (
                        <div key={String(tool.name)} className="rounded-xl border border-border bg-card px-3 py-2.5">
                          <div className="font-mono text-[10.5px] text-foreground">{String(tool.name)}</div>
                          <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                            {String(tool.description ?? "")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </Section>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center px-6 text-center text-[12px] text-muted">
            No context is available yet.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
