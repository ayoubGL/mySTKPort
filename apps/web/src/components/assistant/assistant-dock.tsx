"use client";

import {
  ArrowUpRight,
  Compass,
  Database,
  LoaderCircle,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CompassMark } from "@/components/common/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  api,
  errorMessage,
  type AssistantCitation,
  type AssistantStatus,
} from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

import { MarkdownLite } from "./markdown-lite";

type ToolLine = {
  id: string;
  name: string;
  pending: boolean;
  ok?: boolean;
};

type DockMessage = {
  key: string;
  role: "user" | "assistant";
  content: string;
  citations: AssistantCitation[];
  tools: ToolLine[];
  warnings: string[];
  error?: string;
  live?: boolean;
};

const TOOL_LABELS: Record<string, string> = {
  get_portfolio_summary: "Portfolio summary",
  get_holding_detail: "Holding detail",
  get_health_scores: "Health scores",
  get_monthly_plan: "Monthly plan",
  get_history: "History",
  get_dividends: "Dividend ledger",
  run_what_if: "What-if",
  get_projection: "Projection",
  get_news: "News status",
  search_notes: "Journal",
  get_settings_and_rules: "Rules",
};

const PROMPTS: Record<string, { label: string; prompt: string }[]> = {
  overview: [
    { label: "Challenge my allocation", prompt: "What is the most important concentration or dividend-health risk on this page, and what would change it?" },
    { label: "Explain the numbers", prompt: "Explain the main figures in my overview using the local tools. Flag anything that is stale or missing." },
  ],
  plan: [
    { label: "Challenge this plan", prompt: "Challenge this month's recommendation against my pinned rules. What rules fired, what was excluded, and what would change the plan?" },
    { label: "Question the trade-off", prompt: "What trade-offs does this plan make between income, diversification, quality and fees?" },
  ],
  holdings: [
    { label: "Stress-test this holding", prompt: "Walk me through the dividend health and concentration risk of this holding. What should I question?" },
    { label: "Explain the income", prompt: "How much income does this holding contribute, and what data gaps or dividend risks should I know about?" },
  ],
  dividends: [
    { label: "Test the income", prompt: "How resilient is my dividend income? Use the recorded payments and health flags, and disclose any missing data." },
    { label: "What could cut income?", prompt: "Which holdings have the weakest dividend coverage or cut history? Use the health scores, not a forecast." },
  ],
  projections: [
    { label: "Interrogate the scenario", prompt: "Explain what drives this scenario, which assumptions matter most, and why it is not a forecast." },
    { label: "What would change it?", prompt: "What assumptions or contribution changes would most affect this projection? Use tools and label uncertainty." },
  ],
  discover: [
    { label: "Check a candidate", prompt: "Explain how the watchlist candidates score on health, sector gaps and income. What should I be sceptical about?" },
    { label: "Avoid a hype buy", prompt: "Challenge me if I am chasing yield. What does the local health data say about the watchlist?" },
  ],
  history: [
    { label: "Explain the history", prompt: "Explain the recorded portfolio history and decisions on this page, and flag any missing data." },
    { label: "Score past decisions", prompt: "Help me interpret my past decisions without pretending the outcome was predictable." },
  ],
  import: [
    { label: "Check the data", prompt: "What should I verify before committing this import? Use the local import and data-freshness context." },
  ],
  settings: [
    { label: "Review my rules", prompt: "Summarise my settings and pinned rules, and point out any inconsistency or missing fee/tax input." },
  ],
  generic: [
    { label: "Check my portfolio", prompt: "Give me a grounded overview of my portfolio's income, concentration and health risks." },
    { label: "Walk through the plan", prompt: "Walk me through this month's recommendation and what would change it." },
  ],
};

function shortDate(value: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "short" }).format(
    new Date(value),
  );
}

export function AssistantDock({
  open,
  onOpenChange,
  pageContext,
  contextKey,
  ticker,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageContext: string;
  contextKey: string;
  ticker?: string | null;
}) {
  const [messages, setMessages] = useState<DockMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const counter = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const statusQuery = useQuery({
    queryKey: ["assistant", "status"],
    queryFn: api.assistantStatus,
    staleTime: 60_000,
    enabled: open,
  });
  const status: AssistantStatus | undefined = statusQuery.data;
  const prompts = PROMPTS[contextKey] ?? PROMPTS.generic ?? [];

  useEffect(() => {
    if (!open) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [open, messages]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 120)}px`;
  }, [draft]);

  function reset() {
    abortRef.current?.abort();
    streamingRef.current = false;
    setStreaming(false);
    setMessages([]);
    setConversationId(null);
    setDraft("");
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  }

  function stop() {
    abortRef.current?.abort();
  }

  function updateAssistant(key: string, partial: Partial<DockMessage>) {
    setMessages((current) =>
      current.map((message) => (message.key === key ? { ...message, ...partial } : message)),
    );
  }

  async function send(contentOverride?: string) {
    const content = (contentOverride ?? draft).trim();
    if (!content || streamingRef.current) return;
    if (!status?.configured) {
      toast.error("The assistant is not configured yet.");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    streamingRef.current = true;
    setStreaming(true);
    counter.current += 1;
    const assistantKey = `dock-${counter.current}`;
    setMessages((current) => [
      ...current,
      {
        key: `dock-user-${counter.current}`,
        role: "user",
        content,
        citations: [],
        tools: [],
        warnings: [],
      },
      {
        key: assistantKey,
        role: "assistant",
        content: "",
        citations: [],
        tools: [],
        warnings: [],
        live: true,
      },
    ]);
    setDraft("");

    try {
      await api.assistantChat(
        {
          conversation_id: conversationId,
          message: content,
          page_context: pageContext,
        },
        ({ event, data }) => {
          if (event === "meta") {
            const id = Number(data.conversation_id);
            if (Number.isFinite(id)) setConversationId(id);
            return;
          }
          if (event === "tool_start") {
            const id = String(data.id);
            setMessages((current) =>
              current.map((message) =>
                message.key === assistantKey
                  ? {
                      ...message,
                      tools: [
                        ...message.tools.filter((tool) => tool.id !== id),
                        { id, name: String(data.name), pending: true },
                      ],
                    }
                  : message,
              ),
            );
            return;
          }
          if (event === "tool_result") {
            const id = String(data.id);
            setMessages((current) =>
              current.map((message) =>
                message.key === assistantKey
                  ? {
                      ...message,
                      tools: message.tools.map((tool) =>
                        tool.id === id
                          ? { ...tool, pending: false, ok: Boolean(data.ok) }
                          : tool,
                      ),
                    }
                  : message,
              ),
            );
            return;
          }
          if (event === "text_delta") {
            const text = String(data.text ?? "");
            if (!text) return;
            setMessages((current) =>
              current.map((message) =>
                message.key === assistantKey
                  ? { ...message, content: message.content + text }
                  : message,
              ),
            );
            return;
          }
          if (event === "complete") {
            const id = Number(data.conversation_id);
            if (Number.isFinite(id)) setConversationId(id);
            const warning =
              Number((data.guard as { masked?: number } | undefined)?.masked ?? 0) > 0
                ? "A number without a tool source was withheld."
                : "";
            updateAssistant(assistantKey, {
              content: String(data.content ?? ""),
              citations: (data.citations ?? []) as AssistantCitation[],
              tools: ((data.tool_calls ?? []) as { id: string; name: string; ok: boolean }[]).map(
                (call) => ({ id: call.id, name: call.name, pending: false, ok: call.ok }),
              ),
              warnings: warning ? [warning] : [],
              live: false,
            });
            return;
          }
          if (event === "error") {
            updateAssistant(assistantKey, {
              content: String(data.partial ?? ""),
              error: String(data.message ?? "The assistant could not complete the reply."),
              live: false,
            });
            toast.error(String(data.message ?? "The assistant could not complete the reply."));
          }
        },
        controller.signal,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        updateAssistant(assistantKey, { live: false });
        return;
      }
      const message = errorMessage(error);
      updateAssistant(assistantKey, { live: false, error: message });
      toast.error(message);
    } finally {
      streamingRef.current = false;
      setStreaming(false);
      abortRef.current = null;
    }
  }

  const fullHref = (() => {
    const params = new URLSearchParams();
    if (conversationId) params.set("conversation", String(conversationId));
    if (contextKey) params.set("context", contextKey);
    if (ticker) params.set("ticker", ticker);
    const query = params.toString();
    return `/assistant${query ? `?${query}` : ""}`;
  })();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) abortRef.current?.abort();
        onOpenChange(next);
      }}
    >
      <DialogContent layout="custom"
        showClose={false}
        className="left-auto right-0 top-0 flex h-dvh w-full max-w-[470px] translate-x-0 translate-y-0 flex-col rounded-none border-y-0 border-r-0 p-0 sm:rounded-l-[28px] sm:border-l"
      >
        <DialogTitle className="sr-only">Ask Dividend Compass</DialogTitle>
        <header className="flex items-center gap-3 border-b border-border bg-card/90 px-4 py-3.5">
          <span className="flex size-9 items-center justify-center rounded-[12px] border border-accent/15 bg-accent-soft text-accent">
            <CompassMark size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold tracking-[-0.015em] text-foreground">
                Ask Dividend Compass
              </span>
              {status?.demo_coach ? (
                <Badge variant="gold" className="px-1.5 py-0.5 text-[8.5px]">
                  Demo
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[9.5px] text-muted-2">{pageContext}</p>
          </div>
          <Button
            variant="ghost"
            size="iconSm"
            onClick={reset}
            disabled={!messages.length || streaming}
            aria-label="Start a new conversation"
            title="New conversation"
          >
            <Plus />
          </Button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="focus-ring rounded-full p-2 text-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
            aria-label="Close assistant panel"
          >
            <X className="size-4" />
          </button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-surface/30 px-4 py-4">
          {!messages.length ? (
            <div className="flex h-full flex-col justify-center">
              <div className="flex size-10 items-center justify-center rounded-2xl border border-border bg-card text-accent">
                <Compass className="size-4.5" />
              </div>
              <h2 className="mt-3 font-display text-[26px] leading-[1.16] tracking-[-0.03em] text-foreground">
                A question about this page?
              </h2>
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                The panel reads only the local data it can cite. Ask broadly; it will fetch the
                relevant tools first.
              </p>
              <div className="mt-4 space-y-2">
                {prompts.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void send(item.prompt)}
                    disabled={!status?.configured}
                    className="focus-ring group flex w-full items-start gap-3 rounded-2xl border border-border bg-card p-3 text-left transition-colors hover:border-accent/25 hover:shadow-soft disabled:opacity-50"
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <Sparkles className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11.5px] font-medium text-foreground">
                        {item.label}
                      </span>
                      <span className="mt-0.5 block line-clamp-2 text-[10px] leading-relaxed text-muted">
                        {item.prompt}
                      </span>
                    </span>
                    <ArrowUpRight className="size-3 text-muted-2 group-hover:text-accent" />
                  </button>
                ))}
              </div>
              {status && !status.configured ? (
                <p className="mt-4 rounded-xl border border-watch/20 bg-watch-soft px-3 py-2 text-[10px] leading-relaxed text-watch">
                  {status.message}
                </p>
              ) : null}
              {status?.demo_coach ? (
                <p className="mt-4 flex items-start gap-2 text-[9.5px] leading-relaxed text-muted-2">
                  <Sparkles className="mt-0.5 size-3 shrink-0 text-gold" />
                  Deterministic demo coach, not a language model. It uses the same local tools and
                  makes no external AI call.
                </p>
              ) : null}
            </div>
          ) : (
            messages.map((message) =>
              message.role === "user" ? (
                <div key={message.key} className="flex justify-end">
                  <div className="max-w-[88%] rounded-[16px] rounded-tr-md bg-accent-soft px-3.5 py-2.5 text-[11.5px] leading-relaxed text-accent">
                    {message.content}
                  </div>
                </div>
              ) : (
                <div key={message.key}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="flex size-5.5 items-center justify-center rounded-md border border-accent/15 bg-accent-soft text-accent">
                      <CompassMark size={12} />
                    </span>
                    <span className="text-[10px] font-semibold text-foreground">Dividend Compass</span>
                    {message.live ? (
                      <LoaderCircle className="ml-auto size-3 animate-spin text-accent" />
                    ) : (
                      <span className="ml-auto text-[8.5px] text-muted-2">grounded</span>
                    )}
                  </div>
                  <div className="rounded-[16px] rounded-tl-md border border-border bg-card px-3.5 py-3">
                    {message.tools.length ? (
                      <div className="mb-2.5 flex flex-wrap gap-1">
                        {message.tools.map((tool) => (
                          <span
                            key={tool.id}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8.5px]",
                              tool.pending
                                ? "border-accent/20 bg-accent-soft text-accent"
                                : "border-border bg-surface text-muted",
                            )}
                          >
                            {tool.pending ? (
                              <LoaderCircle className="size-2.5 animate-spin" />
                            ) : (
                              <Database className="size-2.5" />
                            )}
                            {TOOL_LABELS[tool.name] ?? tool.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {message.content ? (
                      <MarkdownLite text={message.content} className="text-[12px] leading-[1.68]" />
                    ) : message.live ? (
                      <div className="space-y-2 py-1">
                        <div className="h-2 w-4/5 animate-pulse rounded-full bg-surface" />
                        <div className="h-2 w-3/5 animate-pulse rounded-full bg-surface" />
                      </div>
                    ) : null}
                    {message.warnings.map((warning) => (
                      <div
                        key={warning}
                        className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-watch/20 bg-watch-soft/60 px-2 py-1.5 text-[9.5px] leading-relaxed text-watch"
                      >
                        <ShieldAlert className="mt-0.5 size-3 shrink-0" /> {warning}
                      </div>
                    ))}
                    {message.error ? (
                      <p className="mt-2 rounded-lg border border-danger/20 bg-danger-soft/50 px-2 py-1.5 text-[9.5px] leading-relaxed text-danger">
                        {message.error}
                      </p>
                    ) : null}
                    {message.citations.length ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-border/80 pt-2">
                        {message.citations.slice(0, 3).map((citation) => (
                          <span
                            key={`${citation.tool}-${citation.as_of}`}
                            className="rounded-full border border-border bg-surface px-1.5 py-0.5 text-[8.5px] text-muted"
                            title={citation.source}
                          >
                            {citation.label} · {shortDate(citation.as_of)}
                          </span>
                        ))}
                        <Link
                          href={fullHref}
                          onClick={() => onOpenChange(false)}
                          className="ml-auto inline-flex items-center gap-0.5 text-[8.5px] font-medium text-muted-2 hover:text-accent"
                        >
                          Full assistant <ArrowUpRight className="size-2.5" />
                        </Link>
                      </div>
                    ) : null}
                  </div>
                </div>
              ),
            )
          )}
        </div>

        <div className="border-t border-border bg-card px-3 py-3">
          <div className="rounded-[16px] border border-border bg-surface/65 p-1 focus-within:border-accent/40 focus-within:bg-card">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              disabled={!status?.configured}
              rows={1}
              placeholder="Ask about this page…"
              className="max-h-[120px] min-h-[40px] w-full resize-none bg-transparent px-2.5 py-2 text-[11.5px] leading-relaxed outline-none placeholder:text-muted-2 disabled:opacity-50"
              aria-label="Ask the assistant about this page"
            />
            <div className="flex items-center gap-1.5 px-1 pb-0.5">
              <span className="text-[8.5px] text-muted-2">No orders · no price targets</span>
              <div className="ml-auto">
                {streaming ? (
                  <Button variant="secondary" size="sm" onClick={stop} className="h-7 px-2.5 text-[10px]">
                    <Square /> Stop
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => void send()}
                    disabled={!draft.trim() || !status?.configured}
                    className="h-7 px-2.5 text-[10px]"
                  >
                    <Send /> Ask
                  </Button>
                )}
              </div>
            </div>
          </div>
          <Link
            href={fullHref}
            onClick={() => onOpenChange(false)}
            className="mt-2 flex items-center justify-center gap-1 text-[9px] text-muted-2 transition-colors hover:text-accent"
          >
            Open full assistant, including context inspection <ArrowUpRight className="size-2.5" />
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}
