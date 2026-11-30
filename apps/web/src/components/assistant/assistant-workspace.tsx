"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  CircleAlert,
  Compass,
  Copy,
  Database,
  FileText,
  History,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CompassMark } from "@/components/common/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { Tooltip } from "@/components/ui/tooltip";
import {
  api,
  errorMessage,
  type AssistantCitation,
  type AssistantConversation,
  type AssistantMessage,
  type AssistantStatus,
  type AssistantToolCall,
} from "@/lib/api";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

import { ContextDrawer } from "./context-drawer";
import { MarkdownLite } from "./markdown-lite";

type Snapshot = Record<string, unknown>;

type ToolCallUi = Omit<AssistantToolCall, "result_preview"> & {
  result_preview?: string;
  pending?: boolean;
};

type ChatItem = {
  key: string;
  id?: number;
  role: "user" | "assistant";
  content: string;
  citations: AssistantCitation[];
  toolCalls: ToolCallUi[];
  contextSnapshot: Snapshot | null;
  tokenUsage?: Record<string, unknown> | null;
  live?: boolean;
  stopped?: boolean;
  error?: string;
  warnings?: { code: string; message: string }[];
  guard?: { masked?: number; violations?: { token: string; reason: string }[] } | null;
  createdAt?: string;
};

type StreamKind = "chat" | "regenerate" | "monthly";

const SUGGESTIONS = [
  {
    icon: TrendingUp,
    label: "Where is my risk?",
    prompt:
      "Where is the most important risk in my portfolio right now, using the health scores and concentration data?",
  },
  {
    icon: Compass,
    label: "Walk through the plan",
    prompt:
      "Walk me through this month's recommendation. What rules fired, what is excluded, and what would change it?",
  },
  {
    icon: CalendarClock,
    label: "Dividend durability",
    prompt:
      "Are my dividends well covered, and which holdings have the weakest dividend-health signals?",
  },
  {
    icon: Wallet,
    label: "Challenge my budget",
    prompt:
      "I am about to deploy my monthly contribution. Challenge that decision against my pinned rules and current allocation.",
  },
];

const SUGGESTIONS_BY_CONTEXT: Record<string, { label: string; prompt: string }> = {
  "what-if": {
    label: "Stress-test the what-if",
    prompt:
      "Help me challenge this what-if scenario. What are the concentration, dividend-health and fee trade-offs I should consider?",
  },
  plan: {
    label: "Challenge the plan",
    prompt:
      "Challenge this month's plan. Which assumptions or constraints would change the recommendation, and is anything excluded for a good reason?",
  },
  holdings: {
    label: "Check the holding",
    prompt:
      "Walk me through the dividend health, concentration and income contribution of this holding. What should I question?",
  },
  dividends: {
    label: "Test income resilience",
    prompt:
      "How resilient is my dividend income? Use the recorded payments and health flags, and tell me what data is missing.",
  },
  projections: {
    label: "Interrogate the scenario",
    prompt:
      "Explain what drives this projection, which assumptions matter most, and why it is not a forecast.",
  },
};

const TOOL_LABELS: Record<string, string> = {
  get_portfolio_summary: "Portfolio summary",
  get_holding_detail: "Holding detail",
  get_health_scores: "Health scores",
  get_monthly_plan: "Monthly plan",
  get_history: "Portfolio history",
  get_dividends: "Dividend ledger",
  run_what_if: "What-if sandbox",
  get_projection: "Projection scenarios",
  get_news: "News status",
  search_notes: "Decision journal",
  get_settings_and_rules: "Rules & settings",
};

function toChatItem(message: AssistantMessage): ChatItem {
  return {
    key: `saved-${message.id}`,
    id: message.id,
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.content,
    citations: (message.citations ?? []) as AssistantCitation[],
    toolCalls: (message.tool_calls ?? []) as unknown as ToolCallUi[],
    contextSnapshot: (message.context_snapshot ?? null) as Snapshot | null,
    tokenUsage: message.token_usage as Record<string, unknown> | null,
    createdAt: message.created_at,
  };
}

function asConversations(data: AssistantConversation[] | undefined) {
  return data ?? [];
}

function dateLabel(value: string | undefined | null) {
  if (!value) return "";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date);
  }
  return formatDate(date);
}

function monthLabel() {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "Europe/Oslo",
  }).format(new Date());
}

function ToolTrace({ calls, live }: { calls: ToolCallUi[]; live?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!calls.length) return null;
  if (live) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {calls.map((call) => (
          <span
            key={call.id}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px]",
              call.pending
                ? "border-accent/20 bg-accent-soft text-accent"
                : "border-border bg-surface text-muted",
            )}
          >
            {call.pending ? (
              <LoaderCircle className="size-3 animate-spin" />
            ) : (
              <Check className="size-3 text-healthy" />
            )}
            {TOOL_LABELS[call.name] ?? call.name}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[10px] font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground-soft"
        aria-expanded={open}
      >
        <Database className="size-3" />
        {calls.length} tool {calls.length === 1 ? "call" : "calls"}
        <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="mt-2 space-y-1.5 rounded-xl border border-border bg-surface/35 p-2">
          {calls.map((call) => (
            <div
              key={`${call.id}-${call.name}`}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-card/80 px-2.5 py-1.5 text-[10px]"
            >
              <span className="font-mono text-foreground-soft">{call.name}</span>
              <span className={call.ok ? "text-healthy" : "text-danger"}>
                {call.ok ? "ok" : "error"}
              </span>
              <span className="text-muted-2">{call.as_of ? formatDate(call.as_of) : ""}</span>
              <span className="w-full text-muted">{call.summary}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Citations({
  citations,
  contextSnapshot,
  onInspect,
}: {
  citations: AssistantCitation[];
  contextSnapshot: Snapshot | null;
  onInspect: () => void;
}) {
  if (!citations.length && !contextSnapshot) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border/80 pt-3">
      <span className="mr-1 inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
        <Database className="size-3" /> Sources
      </span>
      {citations.map((citation) => (
        <Tooltip
          key={`${citation.tool}-${citation.as_of}`}
          content={
            <span>
              <strong>{citation.tool}</strong>
              <br />
              {citation.source}
              <br />
              As of {formatDateTime(citation.as_of)}
            </span>
          }
        >
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface/60 px-2 py-0.5 text-[9.5px] text-muted transition-colors hover:border-border-strong hover:text-foreground-soft">
            {citation.label}
            <span className="text-muted-2">· {formatDate(citation.as_of)}</span>
          </span>
        </Tooltip>
      ))}
      {contextSnapshot ? (
        <button
          type="button"
          onClick={onInspect}
          className="focus-ring ml-auto inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium text-muted transition-colors hover:text-accent"
        >
          Inspect context <ArrowUpRight className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

function AssistantNote({
  item,
  isLast,
  streaming,
  onInspect,
  onRegenerate,
}: {
  item: ChatItem;
  isLast: boolean;
  streaming: boolean;
  onInspect: (item: ChatItem) => void;
  onRegenerate: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not access the clipboard.");
    }
  }

  return (
    <div className="group/note max-w-[52rem]">
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className="flex size-7 items-center justify-center rounded-[10px] border border-accent/15 bg-accent-soft text-accent">
          <CompassMark size={15} />
        </span>
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-[11.5px] font-semibold tracking-[-0.01em] text-foreground">
            Dividend Compass
          </span>
          <span className="text-[9.5px] text-muted-2">
            {item.live
              ? "reading local data"
              : item.createdAt
                ? dateLabel(item.createdAt)
                : "grounded reply"}
          </span>
        </div>
        {item.live ? (
          <span className="ml-auto flex items-center gap-1 text-[9px] font-medium uppercase tracking-[0.08em] text-accent">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-50" />
              <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
            </span>
            Thinking
          </span>
        ) : (
          <span className="ml-auto flex items-center gap-1 text-[9px] text-muted-2 opacity-0 transition-opacity group-hover/note:opacity-100">
            <ShieldCheck className="size-3" /> guarded
          </span>
        )}
      </div>

      <div className="rounded-[20px] rounded-tl-md border border-border bg-card px-4 py-4 shadow-soft sm:px-5 sm:py-4.5">
        <ToolTrace calls={item.toolCalls} live={item.live} />
        {item.content ? (
          <MarkdownLite text={item.content} />
        ) : item.live ? (
          <div className="space-y-2.5 py-1" aria-label="Assistant is thinking">
            <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-surface" />
            <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-surface" />
          </div>
        ) : null}
        {item.live && item.content ? (
          <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse rounded-full bg-accent align-middle" />
        ) : null}

        {item.warnings?.some((warning) => warning.code === "number_withheld") ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-watch/20 bg-watch-soft/60 px-3 py-2 text-[10.5px] leading-relaxed text-watch">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              The numeric guard withheld at least one number because it was not returned by a
              tool or trusted local context.
            </span>
          </div>
        ) : null}

        {item.error ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/20 bg-danger-soft/55 px-3 py-2.5 text-[11px] leading-relaxed text-danger">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{item.error}</span>
          </div>
        ) : null}

        {item.stopped ? (
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[9.5px] text-muted">
            <Square className="size-2.5" /> Stopped by you
          </div>
        ) : null}

        <Citations
          citations={item.citations}
          contextSnapshot={item.contextSnapshot}
          onInspect={() => onInspect(item)}
        />
      </div>

      {!item.live ? (
        <div className="mt-1.5 flex items-center gap-0.5 pl-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px] text-muted-2" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </Button>
          {isLast && !streaming ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[10px] text-muted-2"
              onClick={onRegenerate}
            >
              <RotateCcw /> Regenerate
            </Button>
          ) : null}
          {!item.content ? null : (
            <span className="ml-auto hidden text-[8.5px] uppercase tracking-[0.1em] text-muted-2 sm:inline">
              Not financial advice
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

function UserNote({ item }: { item: ChatItem }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[42rem] rounded-[20px] rounded-tr-md border border-accent/10 bg-accent-soft px-4 py-3 text-[13px] leading-relaxed text-accent sm:px-5">
        <p className="whitespace-pre-wrap">{item.content}</p>
      </div>
    </div>
  );
}

function ConversationRail({
  conversations,
  activeId,
  onSelect,
  onNew,
  status,
  loading,
}: {
  conversations: AssistantConversation[];
  activeId: number | null;
  onSelect: (id: number) => void;
  onNew: () => void;
  status?: AssistantStatus;
  loading: boolean;
}) {
  return (
    <aside className="sticky top-24 hidden h-[calc(100dvh-16rem)] min-h-[520px] flex-col overflow-hidden rounded-card border border-border bg-card/65 shadow-soft backdrop-blur-sm lg:flex">
      <div className="p-3.5">
        <Button className="w-full justify-start" variant="secondary" onClick={onNew}>
          <Plus /> New conversation
        </Button>
      </div>
      <div className="flex items-center justify-between px-4 pb-2 pt-2">
        <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-2">
          Recent
        </span>
        <History className="size-3 text-muted-2" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading ? (
          <div className="space-y-1.5 p-1">
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-14 animate-pulse rounded-xl bg-surface" />
            ))}
          </div>
        ) : conversations.length ? (
          <div className="space-y-0.5">
            {conversations.map((conversation) => {
              const active = conversation.id === activeId;
              return (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => onSelect(conversation.id)}
                  className={cn(
                    "focus-ring w-full rounded-xl px-3 py-2.5 text-left transition-colors",
                    active
                      ? "bg-accent-soft text-foreground"
                      : "text-foreground-soft hover:bg-foreground/[0.035]",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <MessageCircle
                      className={cn(
                        "mt-0.5 size-3.5 shrink-0",
                        active ? "text-accent" : "text-muted-2",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[11.5px] font-medium leading-snug">
                        {conversation.title}
                      </p>
                      <p className="mt-1 text-[9px] text-muted-2">
                        {dateLabel(conversation.last_message_at ?? conversation.updated_at)}
                        {conversation.message_count
                          ? ` · ${Math.ceil(conversation.message_count / 2)} turn${Math.ceil(conversation.message_count / 2) === 1 ? "" : "s"}`
                          : ""}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="px-3 py-6 text-[11px] leading-relaxed text-muted-2">
            Your conversations stay in this local database.
          </p>
        )}
      </div>
      <div className="border-t border-border bg-surface/40 px-4 py-3.5">
        <div className="flex items-center gap-2 text-[10px] font-medium text-foreground-soft">
          <LockKeyhole className="size-3 text-accent" />
          Local context, inspectable
        </div>
        <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-2">
          Only the context you can inspect is sent to the assistant model. No broker credentials
          are stored or requested.
        </p>
        <div className="mt-2.5 flex items-center gap-1.5">
          <span
            className={cn(
              "size-1.5 rounded-full",
              status?.configured ? "bg-healthy" : "bg-muted-2",
            )}
          />
          <span className="text-[9px] text-muted">
            {status?.demo_coach
              ? "Demo coach · deterministic"
              : status?.configured
                ? status.model
                : "Assistant not configured"}
          </span>
        </div>
      </div>
    </aside>
  );
}

export function AssistantWorkspace({
  initialConversationId,
  initialPageContext,
  initialDraft = "",
}: {
  initialConversationId: number | null;
  initialPageContext: string | null;
  initialDraft?: string;
}) {
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<number | null>(initialConversationId);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [draft, setDraft] = useState(initialDraft);
  const [streaming, setStreaming] = useState(false);
  const [pageContext, setPageContext] = useState<string | null>(initialPageContext);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextSnapshot, setContextSnapshot] = useState<Snapshot | null>(null);
  const [contextPreviewMode, setContextPreviewMode] = useState(false);
  const [contextLoading, setContextLoading] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const streamConversationRef = useRef<number | null>(null);
  const counter = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const appliedConversationRef = useRef<number | null>(null);

  const statusQuery = useQuery({
    queryKey: ["assistant", "status"],
    queryFn: api.assistantStatus,
    staleTime: 60_000,
  });
  const conversationsQuery = useQuery({
    queryKey: ["assistant", "conversations"],
    queryFn: () => api.assistantConversations(40),
    staleTime: 15_000,
  });
  const conversationQuery = useQuery({
    queryKey: ["assistant", "conversation", activeId],
    queryFn: () => api.assistantConversation(activeId as number),
    enabled: activeId !== null && !streaming,
    staleTime: 10_000,
  });

  const conversations = asConversations(conversationsQuery.data);
  const activeConversation = useMemo(
    () =>
      conversationQuery.data ??
      conversations.find((conversation) => conversation.id === activeId) ??
      null,
    [conversationQuery.data, conversations, activeId],
  );

  useEffect(() => {
    if (!conversationQuery.data || streamingRef.current) return;
    if (conversationQuery.data.id !== activeId) return;
    if (appliedConversationRef.current === activeId) return;
    appliedConversationRef.current = activeId;
    setMessages(conversationQuery.data.messages.map(toChatItem));
  }, [activeId, conversationQuery.data]);

  useEffect(() => {
    if (!messages.length || !stickToBottom.current) return;
    const node = scrollRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      node.scrollTop = node.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 168)}px`;
  }, [draft]);

  const lastAssistantKey = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "assistant") return messages[index]?.key ?? null;
    }
    return null;
  }, [messages]);

  const canSend = draft.trim().length > 0 && !streaming && Boolean(statusQuery.data?.configured);
  const suggestions = useMemo(() => {
    const contextKey = initialPageContext?.toLowerCase().includes("what-if")
      ? "what-if"
      : initialPageContext?.toLowerCase().includes("plan")
        ? "plan"
        : initialPageContext?.toLowerCase().includes("holding")
          ? "holdings"
          : initialPageContext?.toLowerCase().includes("dividend")
            ? "dividends"
            : initialPageContext?.toLowerCase().includes("projection")
              ? "projections"
              : null;
    const contextSuggestion = contextKey ? SUGGESTIONS_BY_CONTEXT[contextKey] : null;
    return contextSuggestion
      ? [{ icon: Sparkles, ...contextSuggestion }, ...SUGGESTIONS.slice(0, 3)]
      : SUGGESTIONS;
  }, [initialPageContext]);

  function setUrlConversation(id: number | null) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("conversation", String(id));
    else url.searchParams.delete("conversation");
    window.history.replaceState({}, "", url.toString());
  }

  function stop() {
    abortRef.current?.abort();
  }

  function updateAssistant(key: string, partial: Partial<ChatItem>) {
    setMessages((current) =>
      current.map((message) => (message.key === key ? { ...message, ...partial } : message)),
    );
  }

  function updateToolCall(key: string, call: ToolCallUi) {
    setMessages((current) =>
      current.map((message) => {
        if (message.key !== key) return message;
        const exists = message.toolCalls.some((item) => item.id === call.id);
        return {
          ...message,
          toolCalls: exists
            ? message.toolCalls.map((item) => (item.id === call.id ? { ...item, ...call } : item))
            : [...message.toolCalls, call],
        };
      }),
    );
  }

  async function runStream(kind: StreamKind, content: string) {
    if (streamingRef.current) return;
    const status = statusQuery.data;
    if (!status?.configured) {
      toast.error("The assistant is not configured yet.");
      return;
    }
    if (kind === "regenerate" && activeId === null) return;

    const controller = new AbortController();
    abortRef.current = controller;
    streamingRef.current = true;
    setStreaming(true);
    stickToBottom.current = true;
    counter.current += 1;
    const token = counter.current;
    const assistantKey = `live-${token}`;
    const userKey = `user-${token}`;
    const assistant: ChatItem = {
      key: assistantKey,
      role: "assistant",
      content: "",
      citations: [],
      toolCalls: [],
      contextSnapshot: null,
      live: true,
      warnings: [],
    };

    if (kind === "monthly") {
      streamConversationRef.current = null;
      setActiveId(null);
      setMessages([
        {
          key: userKey,
          role: "user",
          content: `Please generate my monthly review for ${monthLabel()}.`,
          citations: [],
          toolCalls: [],
          contextSnapshot: null,
        },
        assistant,
      ]);
    } else if (kind === "regenerate") {
      setMessages((current) => {
        const withoutLast = [...current];
        for (let index = withoutLast.length - 1; index >= 0; index -= 1) {
          if (withoutLast[index]?.role === "assistant") {
            withoutLast.splice(index, 1);
            break;
          }
        }
        return [...withoutLast, assistant];
      });
    } else {
      streamConversationRef.current = activeId;
      setMessages((current) => [
        ...current,
        {
          key: userKey,
          role: "user",
          content,
          citations: [],
          toolCalls: [],
          contextSnapshot: null,
        },
        assistant,
      ]);
    }
    setDraft("");
    setPageContext(null);

    let sawComplete = false;
    const handler = (event: { event: string; data: Record<string, unknown> }) => {
      const data = event.data;
      if (event.event === "meta") {
        const id = Number(data.conversation_id);
        if (Number.isFinite(id)) streamConversationRef.current = id;
        return;
      }
      if (event.event === "tool_start") {
        updateToolCall(assistantKey, {
          id: String(data.id),
          name: String(data.name),
          input: (data.input ?? {}) as Record<string, unknown>,
          ok: false,
          summary: "Reading local data…",
          as_of: "",
          source: "",
          pending: true,
        });
        return;
      }
      if (event.event === "tool_result") {
        updateToolCall(assistantKey, {
          id: String(data.id),
          name: String(data.name),
          input: {},
          ok: Boolean(data.ok),
          summary: String(data.summary ?? ""),
          as_of: String(data.as_of ?? ""),
          source: String(data.source ?? ""),
          pending: false,
        });
        return;
      }
      if (event.event === "text_delta") {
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
      if (event.event === "warning") {
        setMessages((current) =>
          current.map((message) => {
            if (message.key !== assistantKey) return message;
            const warning = {
              code: String(data.code ?? "warning"),
              message: String(data.message ?? ""),
            };
            const warnings = message.warnings ?? [];
            return {
              ...message,
              warnings: warnings.some((item) => item.code === warning.code)
                ? warnings
                : [...warnings, warning],
            };
          }),
        );
        return;
      }
      if (event.event === "complete") {
        sawComplete = true;
        const id = Number(data.conversation_id);
        updateAssistant(assistantKey, {
          id: Number(data.message_id),
          content: String(data.content ?? ""),
          citations: (data.citations ?? []) as AssistantCitation[],
          toolCalls: (data.tool_calls ?? []) as ToolCallUi[],
          contextSnapshot: (data.context ?? null) as Snapshot | null,
          tokenUsage: (data.token_usage ?? null) as Record<string, unknown> | null,
          warnings: (data.warnings ?? []) as { code: string; message: string }[],
          guard: (data.guard ?? null) as ChatItem["guard"],
          live: false,
          createdAt: String(data.created_at ?? new Date().toISOString()),
        });
        if (Number.isFinite(id)) {
          setActiveId(id);
          setUrlConversation(id);
        }
        void queryClient.invalidateQueries({ queryKey: ["assistant", "conversations"] });
        if (Number.isFinite(id)) {
          void queryClient.invalidateQueries({
            queryKey: ["assistant", "conversation", id],
          });
        }
        return;
      }
      if (event.event === "error") {
        const id = Number(data.conversation_id);
        const partial = String(data.partial ?? "");
        setMessages((current) =>
          current.map((message) =>
            message.key === assistantKey
              ? {
                  ...message,
                  content: partial || message.content,
                  live: false,
                  error: String(data.message ?? "The assistant could not complete the reply."),
                  id: data.message_id ? Number(data.message_id) : message.id,
                }
              : message,
          ),
        );
        if (Number.isFinite(id)) {
          setActiveId(id);
          setUrlConversation(id);
        }
        void queryClient.invalidateQueries({ queryKey: ["assistant", "conversations"] });
        toast.error(String(data.message ?? "The assistant could not complete the reply."));
        streamingRef.current = false;
        setStreaming(false);
      }
    };

    try {
      if (kind === "monthly") {
        await api.assistantMonthlyReview(
          { page_context: pageContext },
          handler,
          controller.signal,
        );
      } else if (kind === "regenerate") {
        await api.assistantRegenerate(activeId as number, handler, controller.signal);
      } else {
        await api.assistantChat(
          { conversation_id: activeId, message: content, page_context: pageContext },
          handler,
          controller.signal,
        );
      }
      const conversationId = streamConversationRef.current;
      if (conversationId) {
        setActiveId(conversationId);
        setUrlConversation(conversationId);
        void queryClient.invalidateQueries({
          queryKey: ["assistant", "conversation", conversationId],
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setMessages((current) =>
          current.map((message) =>
            message.key === assistantKey ? { ...message, live: false, stopped: true } : message,
          ),
        );
        const conversationId = streamConversationRef.current;
        if (conversationId) {
          void queryClient.invalidateQueries({
            queryKey: ["assistant", "conversation", conversationId],
          });
        }
        return;
      }
      const message = errorMessage(error);
      setMessages((current) =>
        current.map((item) =>
          item.key === assistantKey
            ? {
                ...item,
                live: false,
                error: sawComplete ? undefined : message,
              }
            : item,
        ),
      );
      if (!sawComplete) toast.error(message);
      else toast.warning(message);
    } finally {
      streamingRef.current = false;
      setStreaming(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
  }

  function send() {
    const content = draft.trim();
    if (!content || !canSend) return;
    void runStream("chat", content);
  }

  function newConversation() {
    if (streamingRef.current) abortRef.current?.abort();
    appliedConversationRef.current = null;
    setActiveId(null);
    setMessages([]);
    setDraft("");
    setUrlConversation(null);
    setContextSnapshot(null);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  }

  function selectConversation(id: number) {
    if (id === activeId) return;
    if (streamingRef.current) abortRef.current?.abort();
    appliedConversationRef.current = null;
    setActiveId(id);
    setMessages([]);
    setDraft("");
    setUrlConversation(id);
  }

  async function previewContext() {
    setContextOpen(true);
    setContextPreviewMode(true);
    setContextLoading(true);
    setContextSnapshot(null);
    try {
      const snapshot = await api.assistantContextPreview({
        conversation_id: activeId,
        message: draft.trim() || "Preview with no draft question yet.",
        page_context: pageContext,
      });
      setContextSnapshot(snapshot);
    } catch (error) {
      setContextOpen(false);
      toast.error(errorMessage(error));
    } finally {
      setContextLoading(false);
    }
  }

  function inspectContext(item: ChatItem) {
    if (!item.contextSnapshot) {
      toast.info("No stored context snapshot for this message.");
      return;
    }
    setContextPreviewMode(false);
    setContextSnapshot(item.contextSnapshot);
    setContextOpen(true);
  }

  function regenerate() {
    if (activeId === null || streaming) return;
    void runStream("regenerate", "");
  }

  const status = statusQuery.data;
  const showSetup = statusQuery.isSuccess && !status?.configured;
  const activeTitle = activeConversation?.title ?? (messages.length ? "New conversation" : null);

  return (
    <div className="space-y-5">
      <div className="hidden lg:block">
        <PageHeader
          eyebrow={
            <span className="flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-healthy" /> Advisory workspace
            </span>
          }
          title="Assistant"
          description="A careful second opinion grounded in your local portfolio. It explains tools and rules; it does not predict prices or place orders."
          actions={
            <>
              {status?.demo_coach ? (
                <Badge variant="gold" className="h-8 px-3">
                  <Sparkles /> Demo coach · not AI
                </Badge>
              ) : status?.configured ? (
                <Badge variant="accent" className="h-8 px-3">
                  <ShieldCheck /> {status.model}
                </Badge>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void runStream("monthly", "")}
                disabled={streaming || !status?.configured}
              >
                <Sparkles /> Monthly review
              </Button>
            </>
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[252px_minmax(0,1fr)]">
        <ConversationRail
          conversations={conversations}
          activeId={activeId}
          onSelect={selectConversation}
          onNew={newConversation}
          status={status}
          loading={conversationsQuery.isLoading}
        />

        <section className="flex h-[calc(100dvh-11rem)] min-h-[420px] flex-col overflow-hidden rounded-card border border-border bg-card/72 shadow-soft lg:h-[calc(100dvh-16rem)] lg:min-h-[520px]">
          <div className="flex items-center gap-3 border-b border-border bg-card/80 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-pulse rounded-full bg-healthy/40" />
                <span className="relative inline-flex size-2 rounded-full bg-healthy" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[11.5px] font-medium text-foreground">
                  {activeTitle ?? "New conversation"}
                </p>
                <p className="mt-0.5 text-[9px] text-muted-2">
                  {status?.demo_coach
                    ? "Deterministic demo · real local tools"
                    : status?.configured
                      ? "Tools only · numeric guard active"
                      : "Waiting for configuration"}
                </p>
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1 lg:hidden">
              <Button
                variant="ghost"
                size="iconSm"
                onClick={() => setMobileHistoryOpen(true)}
                aria-label="Open conversation history"
                title="Conversation history"
              >
                <History />
              </Button>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={previewContext}
                disabled={streaming}
                aria-label="Preview the exact context that will be sent"
                title="Preview context"
              >
                <FileText />
              </Button>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={() => void runStream("monthly", "")}
                disabled={streaming || !status?.configured}
                aria-label="Generate a monthly review"
                title="Monthly review"
              >
                <Sparkles />
              </Button>
            </div>
            <div className="ml-auto hidden shrink-0 items-center gap-1 lg:flex">
              <Button
                variant="ghost"
                size="iconSm"
                onClick={previewContext}
                disabled={streaming}
                aria-label="Preview the exact context that will be sent"
                title="Preview context"
              >
                <FileText />
              </Button>
            </div>
          </div>

          {status?.demo_coach ? (
            <div className="flex items-center gap-2 border-b border-gold/15 bg-gold-soft/45 px-4 py-2 text-[10px] leading-relaxed text-gold sm:px-5">
              <Sparkles className="size-3 shrink-0" />
              <span>
                Demo coach: deterministic templates, not a language model. Every figure comes
                from the same local tools, and no external AI call is made.
              </span>
            </div>
          ) : null}

          <div
            ref={scrollRef}
            onScroll={(event) => {
              const node = event.currentTarget;
              stickToBottom.current =
                node.scrollHeight - node.scrollTop - node.clientHeight < 140;
            }}
            className="min-h-0 flex-1 overflow-y-auto bg-gradient-to-b from-surface/30 via-card/20 to-card/40 px-4 py-5 sm:px-6 sm:py-6"
          >
            {showSetup ? (
              <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center py-10 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-surface text-muted">
                  <LockKeyhole className="size-5" />
                </div>
                <h2 className="mt-4 font-display text-[26px] font-medium tracking-[-0.03em] text-foreground">
                  The assistant is not configured
                </h2>
                <p className="mt-2 max-w-md text-[12px] leading-relaxed text-muted">
                  {status?.message}
                </p>
                <div className="mt-5 w-full rounded-2xl border border-border bg-card p-4 text-left">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-2">
                    Add to your local .env
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-xl bg-surface px-3 py-2.5 font-mono text-[11px] text-foreground-soft">
                    ANTHROPIC_API_KEY=your-key-here
                  </pre>
                  <p className="mt-2 text-[10px] leading-relaxed text-muted-2">
                    Restart the API after changing .env. In demo mode the deterministic demo
                    coach can run without a key.
                  </p>
                </div>
              </div>
            ) : messages.length === 0 && conversationQuery.isLoading ? (
              <div className="space-y-4 py-2">
                <div className="h-24 max-w-xl animate-pulse rounded-2xl bg-surface" />
                <div className="ml-auto h-14 max-w-sm animate-pulse rounded-2xl bg-surface" />
                <div className="h-28 max-w-xl animate-pulse rounded-2xl bg-surface" />
              </div>
            ) : messages.length === 0 ? (
              <div className="mx-auto flex max-w-3xl flex-col py-4 sm:py-8">
                <div className="flex items-center gap-2 text-[9.5px] font-semibold uppercase tracking-[0.13em] text-accent">
                  <Compass className="size-3.5" /> Ask with context
                </div>
                <h2 className="mt-3 max-w-xl font-display text-[30px] font-medium leading-[1.14] tracking-[-0.035em] text-foreground sm:text-[38px]">
                  A careful second opinion, not a tip sheet.
                </h2>
                <p className="mt-3 max-w-xl text-[13px] leading-[1.7] text-muted">
                  Ask about your holdings, this month&apos;s plan, dividend durability or a
                  decision you are weighing. The assistant reads deterministic local tools and
                  shows the exact context it used.
                </p>
                <div className="mt-5 flex flex-wrap gap-1.5">
                  {[
                    "Cites tool + as-of",
                    "No price targets",
                    "No broker access",
                    "Never places orders",
                  ].map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-2.5 py-1 text-[9.5px] text-muted"
                    >
                      <Check className="size-2.5 text-healthy" /> {item}
                    </span>
                  ))}
                </div>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {suggestions.map((suggestion) => {
                    const Icon = suggestion.icon;
                    return (
                      <button
                        key={suggestion.label}
                        type="button"
                        onClick={() => void runStream("chat", suggestion.prompt)}
                        disabled={!status?.configured || streaming}
                        className="focus-ring group flex items-start gap-3 rounded-2xl border border-border bg-card/80 p-3.5 text-left transition-all hover:border-accent/25 hover:bg-card hover:shadow-soft disabled:opacity-50"
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                          <Icon className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-medium text-foreground">
                            {suggestion.label}
                          </span>
                          <span className="mt-1 block line-clamp-2 text-[10px] leading-relaxed text-muted">
                            {suggestion.prompt}
                          </span>
                        </span>
                        <ArrowUpRight className="size-3 text-muted-2 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto space-y-6">
                {messages.map((item) =>
                  item.role === "user" ? (
                    <UserNote key={item.key} item={item} />
                  ) : (
                    <AssistantNote
                      key={item.key}
                      item={item}
                      isLast={item.key === lastAssistantKey}
                      streaming={streaming}
                      onInspect={inspectContext}
                      onRegenerate={regenerate}
                    />
                  ),
                )}
                <div className="h-1" aria-hidden="true" />
              </div>
            )}
          </div>

          <div className="border-t border-border bg-card/92 px-3 py-3 backdrop-blur sm:px-4">
            <div className="mx-auto max-w-3xl">
              {pageContext ? (
                <div className="mb-2 flex items-center gap-1.5">
                  <Badge variant="neutral" className="max-w-full truncate">
                    <BookOpen className="size-3" /> {pageContext}
                  </Badge>
                  <button
                    type="button"
                    className="text-[9px] text-muted-2 hover:text-foreground"
                    onClick={() => setPageContext(null)}
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
              <div className="relative rounded-[20px] border border-border bg-surface/65 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] focus-within:border-accent/40 focus-within:bg-card">
                <textarea
                  ref={textareaRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      send();
                    }
                  }}
                  disabled={!status?.configured}
                  rows={1}
                  placeholder={
                    status?.configured
                      ? "Ask about a holding, the plan, your income or a decision…"
                      : "Configure the assistant to start."
                  }
                  className="max-h-[168px] min-h-[48px] w-full resize-none bg-transparent px-3 pb-2 pt-2.5 text-[13px] leading-[1.6] text-foreground outline-none placeholder:text-muted-2 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label="Ask the assistant"
                />
                <div className="flex items-center gap-1.5 px-1 pb-0.5">
                  <button
                    type="button"
                    onClick={previewContext}
                    disabled={streaming}
                    className="focus-ring inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9.5px] text-muted-2 transition-colors hover:bg-foreground/5 hover:text-foreground-soft disabled:opacity-50"
                  >
                    <FileText className="size-3" /> Inspect context
                  </button>
                  <span className="hidden text-[8.5px] text-muted-2 sm:inline">
                    Enter to send · Shift + Enter for a new line
                  </span>
                  <div className="ml-auto flex items-center gap-1.5">
                    {streaming ? (
                      <Button variant="secondary" size="sm" onClick={stop}>
                        <Square /> Stop
                      </Button>
                    ) : (
                      <Button size="sm" onClick={send} disabled={!canSend}>
                        <Send /> Ask
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-[8.5px] leading-relaxed text-muted-2">
                  Read-only and advisory. No orders. Numbers are guarded against tool output;
                  not financial or tax advice.
                </p>
                <span className="inline-flex items-center gap-1 text-[8.5px] text-muted-2">
                  <ShieldCheck className="size-2.5" /> Context inspectable
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <Dialog open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
        <DialogContent className="max-w-md p-0">
          <div className="flex items-start gap-3 px-5 pb-3 pr-12 pt-5">
            <div className="flex size-9 items-center justify-center rounded-xl border border-border bg-surface text-muted">
              <History className="size-4" />
            </div>
            <div>
              <DialogTitle>Conversations</DialogTitle>
              <DialogDescription>
                Stored locally. Choose a thread or begin a new one.
              </DialogDescription>
            </div>
          </div>
          <div className="border-t border-border p-3">
            <Button
              className="w-full justify-start"
              variant="secondary"
              onClick={() => {
                newConversation();
                setMobileHistoryOpen(false);
              }}
            >
              <Plus /> New conversation
            </Button>
            <div className="mt-2 max-h-[50vh] space-y-0.5 overflow-y-auto">
              {conversations.length ? (
                conversations.map((conversation) => (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => {
                      selectConversation(conversation.id);
                      setMobileHistoryOpen(false);
                    }}
                    className={cn(
                      "focus-ring w-full rounded-xl px-3 py-2.5 text-left transition-colors",
                      conversation.id === activeId
                        ? "bg-accent-soft text-foreground"
                        : "text-foreground-soft hover:bg-foreground/[0.035]",
                    )}
                  >
                    <p className="line-clamp-2 text-[12px] font-medium leading-snug">
                      {conversation.title}
                    </p>
                    <p className="mt-1 text-[9.5px] text-muted-2">
                      {dateLabel(conversation.last_message_at ?? conversation.updated_at)}
                      {conversation.message_count
                        ? ` · ${Math.ceil(conversation.message_count / 2)} turn${Math.ceil(conversation.message_count / 2) === 1 ? "" : "s"}`
                        : ""}
                    </p>
                  </button>
                ))
              ) : (
                <p className="px-3 py-6 text-center text-[11px] text-muted">
                  No conversations yet.
                </p>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ContextDrawer
        open={contextOpen}
        onOpenChange={setContextOpen}
        snapshot={contextSnapshot}
        loading={contextLoading}
        preview={contextPreviewMode}
      />
    </div>
  );
}
