"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  ChevronDown,
  Lightbulb,
  Loader2,
  PartyPopper,
  Quote,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { advisorApi, useAdvisor, type AdvisorMessage, type AdvisorPayload } from "@/lib/simple-api";
import { cn } from "@/lib/utils";

const kindStyle: Record<AdvisorMessage["kind"], { icon: typeof Bell; label: string }> = {
  alert: { icon: AlertTriangle, label: "Alert" },
  nudge: { icon: Lightbulb, label: "Nudge" },
  reminder: { icon: Bell, label: "Reminder" },
  tip: { icon: Sparkles, label: "Tip" },
  invest: { icon: TrendingUp, label: "Investing" },
  praise: { icon: PartyPopper, label: "Well done" },
};

const toneStyle: Record<AdvisorMessage["tone"], string> = {
  good: "bg-healthy-soft text-healthy",
  info: "bg-info-soft text-info",
  warn: "bg-watch-soft text-watch",
  bad: "bg-danger-soft text-danger",
};

function MessageRow({ message }: { message: AdvisorMessage }) {
  const style = kindStyle[message.kind];
  return (
    <li className="flex gap-3 py-3">
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", toneStyle[message.tone])}>
        <style.icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold leading-snug text-foreground">{message.title}</div>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{message.body}</p>
        {message.action && message.href ? (
          <Link
            href={message.href}
            className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline"
          >
            {message.action} <ArrowRight className="size-3" />
          </Link>
        ) : null}
      </div>
    </li>
  );
}

function AiNote({ data }: { data: AdvisorPayload }) {
  const client = useQueryClient();
  const write = useMutation({
    mutationFn: advisorApi.writeNote,
    onSuccess: (note) => {
      if (note.text) {
        client.setQueryData<AdvisorPayload>(["simple", "advisor"], (old) => (old ? { ...old, note } : old));
      }
    },
  });
  const note = data.note;
  const error = write.data?.error ?? (write.isError ? errorMessage(write.error) : null);

  if (!data.ai_available) {
    return (
      <p className="text-[11.5px] leading-relaxed text-muted-2">
        A personal AI-written note can appear here once an API key (Anthropic or OpenRouter) is
        added on the server.
      </p>
    );
  }
  return (
    <div className="rounded-2xl border border-accent/15 bg-accent-soft/40 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">
          <Sparkles className="size-3.5" /> Your note
        </span>
        <button
          type="button"
          onClick={() => write.mutate()}
          disabled={write.isPending}
          className="focus-ring inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium text-accent hover:bg-accent-soft"
        >
          {write.isPending ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
          {note?.text ? (note.stale ? "Refresh" : "Rewrite") : "Write my note"}
        </button>
      </div>
      {note?.text ? (
        <p className="whitespace-pre-line text-[13px] leading-relaxed text-foreground-soft">{note.text}</p>
      ) : (
        <p className="text-[12.5px] text-muted">
          A short, personal message written from your real numbers. It never invents figures.
        </p>
      )}
      {error ? <p className="mt-2 text-[12px] text-danger">{error}</p> : null}
      {data.ai_provider ? <p className="mt-2 text-[10.5px] text-muted-2">Written by {data.ai_provider}</p> : null}
    </div>
  );
}

export function AdvisorCard() {
  const advisor = useAdvisor();
  const [expanded, setExpanded] = useState(false);

  if (advisor.isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (!advisor.data) return null;
  const data = advisor.data;
  const visible = expanded ? data.messages : data.messages.slice(0, 3);
  const hidden = data.messages.length - visible.length;

  return (
    <Card className="overflow-hidden p-0">
      <div className="grid lg:grid-cols-5">
        <div className="p-5 sm:p-6 lg:col-span-3">
          <div className="eyebrow">Your advisor</div>
          <h2 className="mt-1.5 text-[19px] font-semibold tracking-[-0.025em] text-foreground">{data.headline}</h2>
          <ul className="mt-2 divide-y divide-border">
            <AnimatePresence initial={false}>
              {visible.map((message) => (
                <motion.div
                  key={message.title}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <MessageRow message={message} />
                </motion.div>
              ))}
            </AnimatePresence>
          </ul>
          {hidden > 0 || expanded ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="focus-ring mt-1 inline-flex items-center gap-1 rounded text-[12px] font-medium text-muted hover:text-foreground"
            >
              {expanded ? "Show less" : `${hidden} more`}
              <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
            </button>
          ) : null}
        </div>
        <div className="flex flex-col gap-4 border-t border-border bg-surface/60 p-5 sm:p-6 lg:col-span-2 lg:border-l lg:border-t-0">
          <figure className="relative">
            <Quote className="absolute -left-1 -top-1 size-6 text-accent/20" aria-hidden />
            <blockquote className="font-display relative pl-7 text-[17px] leading-snug tracking-[-0.01em] text-foreground">
              {data.quote.text}
            </blockquote>
            <figcaption className="mt-2 pl-7 text-[11.5px] text-muted">
              — {data.quote.author}
              {data.quote.source ? <span className="text-muted-2">, {data.quote.source}</span> : null}
            </figcaption>
          </figure>
          <div className="mt-auto">
            <AiNote data={data} />
          </div>
        </div>
      </div>
    </Card>
  );
}
