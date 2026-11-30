import type { Metadata } from "next";

import { AssistantWorkspace } from "@/components/assistant/assistant-workspace";

export const metadata: Metadata = {
  title: "Assistant",
  description: "A grounded, read-only assistant for your local dividend portfolio.",
};

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

const CONTEXT_LABELS: Record<string, string> = {
  overview: "overview",
  "what-if": "what-if sandbox",
  plan: "monthly plan",
  holding: "holding detail",
  holdings: "holding detail",
  dividends: "dividends",
  projections: "projections",
  discover: "watchlist",
  import: "import",
  history: "history",
  settings: "settings",
};

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const context = first(params.context);
  const ticker = first(params.ticker);
  const page = first(params.page);
  const conversation = Number(first(params.conversation) ?? "");
  const draft = first(params.prompt) ?? "";
  const contextParts: string[] = [];
  if (context || page) {
    contextParts.push(CONTEXT_LABELS[context ?? page ?? ""] ?? context ?? page ?? "app");
  }
  if (ticker) contextParts.push(ticker.toUpperCase());
  const pageContext = contextParts.length
    ? `Page: ${contextParts.join(" · ")}.`
    : null;

  return (
    <AssistantWorkspace
      initialConversationId={Number.isFinite(conversation) && conversation > 0 ? conversation : null}
      initialPageContext={pageContext}
      initialDraft={draft}
    />
  );
}
