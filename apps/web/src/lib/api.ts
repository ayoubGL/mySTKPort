import type { components } from "@shared/api";

export type Meta = components["schemas"]["MetaOut"];
export type PortfolioSummary = components["schemas"]["PortfolioSummaryOut"];
export type Holding = components["schemas"]["HoldingOut"];
export type Suggestion = components["schemas"]["SuggestionOut"];
export type PlanAction = components["schemas"]["PlanActionOut"];
export type Account = components["schemas"]["AccountOut"];
export type UserSettings = components["schemas"]["UserSettings"];
export type DataQuality = components["schemas"]["DataQualityOut"];
export type Alert = components["schemas"]["AlertOut"];
export type ProviderStatus = components["schemas"]["ProviderStatusOut"];
export type HealthCounts = components["schemas"]["HealthCountsOut"];
export type SuggestionHistory = components["schemas"]["SuggestionHistoryItemOut"];
export type AccountCreate = components["schemas"]["AccountCreate"];
export type PlanRequest = components["schemas"]["PlanRequest"];
export type FollowedStatus = Suggestion["followed"];
export type HoldingDetail = components["schemas"]["HoldingDetailOut"];
export type DividendsPage = components["schemas"]["DividendsPageOut"];
export type DividendEntry = components["schemas"]["DividendEntryOut"];
export type DataRefresh = components["schemas"]["DataRefreshOut"];
export type ImportPreview = components["schemas"]["ImportPreviewOut"];
export type ImportRow = components["schemas"]["ImportRowOut"];
export type ImportBatch = components["schemas"]["ImportBatchOut"];
export type ImportCommit = components["schemas"]["ImportCommitOut"];
export type ImportUndo = components["schemas"]["ImportUndoOut"];
export type ImportDetection = components["schemas"]["ImportDetectionOut"];
export type ImportColumn = components["schemas"]["ImportColumnOut"];
export type ImportRemapRequest = components["schemas"]["ImportRemapRequest"];
export type ImportProfile = components["schemas"]["ImportProfileOut"];
export type NewInstrumentInput = components["schemas"]["NewInstrumentInput"];
export type InstrumentMatch = components["schemas"]["InstrumentMatchOut"];
export type Transaction = components["schemas"]["TransactionOut"];
export type TransactionList = components["schemas"]["TransactionListOut"];
export type ManualTransaction = components["schemas"]["ManualTransactionOut"];
export type ManualTransactionInput = components["schemas"]["ManualTransactionCreate"];
export type FundamentalsOut = components["schemas"]["FundamentalsOut"];
export type PricePoint = components["schemas"]["PricePointOut"];
export type Candidate = components["schemas"]["CandidateOut"];
export type CandidateList = components["schemas"]["CandidateListOut"];
export type WhatIfResult = components["schemas"]["WhatIfResultOut"];
export type TaxEstimate = components["schemas"]["TaxEstimateOut"];
export type Goal = components["schemas"]["GoalOut"];
export type GoalProjection = components["schemas"]["GoalProjectionOut"];
export type IncomeProjection = components["schemas"]["IncomeProjectionOut"];
export type FanChart = components["schemas"]["FanChartOut"];
export type IncomeProjectionRequest = components["schemas"]["IncomeProjectionRequest"];
export type FanRequest = components["schemas"]["FanRequest"];
export type JournalEntry = components["schemas"]["JournalEntryOut"];
export type PinnedFact = components["schemas"]["PinnedFactOut"];
export type AuthStatus = components["schemas"]["AuthStatusOut"];
export type LoginResult = components["schemas"]["LoginOut"];
export type AssistantStatus = components["schemas"]["AssistantStatusOut"];
export type AssistantConversation = components["schemas"]["AssistantConversationOut"];
export type AssistantConversationDetail = components["schemas"]["AssistantConversationDetailOut"];
export type AssistantMessage = components["schemas"]["AssistantMessageOut"];
export type AssistantCitation = components["schemas"]["AssistantCitationOut"];
export type AssistantToolCall = components["schemas"]["AssistantToolCallOut"];
export type AssistantChatRequest = components["schemas"]["AssistantChatRequest"];
export type AssistantStreamEvent = {
  event: string;
  data: Record<string, unknown>;
};
export type AssistantStreamHandler = (event: AssistantStreamEvent) => void;
export type HistorySnapshot = components["schemas"]["HistorySnapshotOut"];
export type HistoryOverview = components["schemas"]["HistoryOverviewOut"];
export type HistorySummary = components["schemas"]["HistorySummaryOut"];
export type HistoryScorecard = components["schemas"]["HistoryScorecardOut"];
export type HistoryOutcomePeriod = components["schemas"]["HistoryOutcomePeriodOut"];
export type HistorySnapshots = components["schemas"]["HistorySnapshotsOut"];
export type BackupFile = components["schemas"]["BackupFileOut"];

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000/api";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "api_error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const AUTH_TOKEN_KEY = "compass:app-password-token";

function authHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const token = window.localStorage.getItem(AUTH_TOKEN_KEY);
    return token ? { "X-App-Password-Token": token } : {};
  } catch {
    return {};
  }
}

function lockIfAuthFailure(payload: { code?: string } | null): void {
  if (typeof window === "undefined") return;
  if (payload?.code !== "password_required") return;
  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage failure
  }
  window.dispatchEvent(new Event("compass:auth-required"));
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    const isFormData = init?.body instanceof FormData;
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...authHeaders(),
        ...(init?.body && !isFormData ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      "The local API is not reachable. Start it with `make dev` and try again.",
      0,
      "offline",
    );
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    let code = "api_error";
    try {
      const payload = (await response.json()) as {
        detail?: string | { msg?: string; message?: string }[] | { message?: string };
        code?: string;
      };
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail)) {
        detail = payload.detail.map((item) => item.msg ?? "Invalid value").join("; ");
      } else if (payload.detail && typeof payload.detail === "object") {
        detail = payload.detail.message ?? "The request could not be completed.";
      }
      if (payload.code) code = payload.code;
      lockIfAuthFailure(payload);
    } catch {
      // Keep the generic message when the API did not return JSON.
    }
    throw new ApiError(detail, response.status, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function streamSSE(
  path: string,
  payload: Record<string, unknown>,
  handler: AssistantStreamHandler,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(
      "The local API is not reachable. Start it with `make dev` and try again.",
      0,
      "offline",
    );
  }
  if (!response.ok) {
    let message = `Assistant request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string; code?: string };
      if (typeof body.detail === "string") message = body.detail;
      lockIfAuthFailure(body);
    } catch {
      // Keep the generic message.
    }
    throw new ApiError(message, response.status, "assistant_error");
  }
  if (!response.body) {
    throw new ApiError("The assistant returned an empty stream.", 502, "empty_stream");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replaceAll("\r\n", "\n");
    let separator = buffer.indexOf("\n\n");
    while (separator !== -1) {
      const frame = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      separator = buffer.indexOf("\n\n");
      if (!frame.trim()) continue;
      let event = "message";
      const dataLines: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (!dataLines.length) continue;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      } catch {
        data = { text: dataLines.join("\n") };
      }
      handler({ event, data });
    }
  }
}

export const api = {
  authStatus: () => request<AuthStatus>("/auth/status"),
  login: (password: string) =>
    request<LoginResult>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  clearAuthToken: () => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore
    }
  },
  setAuthToken: (token: string) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    } catch {
      // ignore
    }
  },
  meta: () => request<Meta>("/meta"),
  health: () => request<Record<string, unknown>>("/health"),
  summary: (params?: { accountId?: number; asOf?: string }) => {
    const search = new URLSearchParams();
    if (params?.accountId) search.set("account_id", String(params.accountId));
    if (params?.asOf) search.set("as_of", params.asOf);
    const query = search.toString();
    return request<PortfolioSummary>(`/portfolio/summary${query ? `?${query}` : ""}`);
  },
  dataStatus: () => request<Record<string, unknown>>("/data/status"),
  settings: () => request<UserSettings>("/settings"),
  patchSettings: (payload: Record<string, unknown>) =>
    request<UserSettings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  accounts: () => request<Account[]>("/accounts"),
  createAccount: (payload: AccountCreate) =>
    request<Account>("/accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  generatePlan: (payload: Partial<PlanRequest> = {}) =>
    request<Suggestion>("/plan/generate", {
      method: "POST",
      body: JSON.stringify({
        cash_nok: payload.cash_nok ?? "0",
        budget_nok: payload.budget_nok ?? null,
        account_id: payload.account_id ?? null,
      }),
    }),
  planHistory: () => request<SuggestionHistory[]>("/plan/history"),
  setFollowed: (id: number, status: FollowedStatus, notes?: string) =>
    request<Suggestion>(`/plan/suggestions/${id}/followed`, {
      method: "PUT",
      body: JSON.stringify({ status, notes: notes ?? null }),
    }),
  holding: (ticker: string, range = "2y") =>
    request<HoldingDetail>(`/portfolio/holdings/${encodeURIComponent(ticker)}?range=${range}`),
  dividends: () => request<DividendsPage>("/dividends"),
  dividendCalendar: (from: string, to: string) =>
    request<DividendEntry[]>(`/dividends/calendar?from=${from}&to=${to}`),
  dataStatusTyped: () =>
    request<{
      demo_mode: boolean;
      providers: ProviderStatus[];
      latest_price_date: string | null;
      market_data_provider: string;
      fx_provider: string;
      llm_configured: boolean;
      scheduler: {
        running: boolean;
        jobs: { id: string; next_run: string | null }[];
      };
      accounts: Account[];
    }>("/data/status"),
  refreshData: () => request<DataRefresh>("/data/refresh", { method: "POST" }),
  previewImport: (file: File, accountId?: number) => {
    const form = new FormData();
    form.append("file", file);
    if (accountId) form.append("account_id", String(accountId));
    return request<ImportPreview>("/imports/preview", { method: "POST", body: form });
  },
  nordnetPreview: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<NordnetPreview>("/imports/nordnet/preview", { method: "POST", body: form });
  },
  nordnetCommit: (file: File, replaceManual: boolean) => {
    const form = new FormData();
    form.append("file", file);
    form.append("replace_manual", String(replaceManual));
    return request<NordnetCommit>("/imports/nordnet/commit", { method: "POST", body: form });
  },
  importPreview: (batchId: number) => request<ImportPreview>(`/imports/${batchId}/preview`),
  remapImport: (batchId: number, payload: ImportRemapRequest) =>
    request<ImportPreview>(`/imports/${batchId}/remap`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resolveImportRow: (
    batchId: number,
    payload: {
      row_number: number;
      instrument_id?: number | null;
      new_instrument?: NewInstrumentInput | null;
    },
  ) =>
    request<ImportPreview>(`/imports/${batchId}/resolve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  commitImport: (batchId: number, payload: { skip_invalid?: boolean; account_id?: number }) =>
    request<ImportCommit>(`/imports/${batchId}/commit`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  undoImport: (batchId: number) =>
    request<ImportUndo>(`/imports/${batchId}/undo`, { method: "POST" }),
  importBatches: () => request<ImportBatch[]>("/imports"),
  transactions: (accountId?: number) =>
    request<TransactionList>(`/transactions${accountId ? `?account_id=${accountId}` : ""}`),
  createTransaction: (payload: Record<string, unknown>) =>
    request<ManualTransaction>("/transactions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateTransaction: (id: number, payload: Record<string, unknown>) =>
    request<Transaction>(`/transactions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteTransaction: (id: number) =>
    request<{ deleted: number; message: string }>(`/transactions/${id}`, {
      method: "DELETE",
    }),
  searchInstruments: (q: string) =>
    request<InstrumentMatch[]>(`/instruments/search?q=${encodeURIComponent(q)}`),
  importProfiles: () => request<ImportProfile[]>("/imports/profiles"),
  saveImportProfile: (payload: {
    name: string;
    mapping: Record<string, string | null>;
    decimal_separator?: "." | "," | null;
    date_format?: string | null;
    format?: string;
  }) =>
    request<ImportProfile>("/imports/profiles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  watchlist: () => request<CandidateList>("/watchlist"),
  addWatchlist: (payload: Record<string, unknown>) =>
    request<Candidate>("/watchlist", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  removeWatchlist: (id: number) =>
    request<{ removed: number; ticker: string | null }>(`/watchlist/${id}`, {
      method: "DELETE",
    }),
  whatIf: (payload: {
    additions?: { ticker: string; amount_nok: string }[];
    removals?: { ticker: string; amount_nok: string }[];
    note?: string;
  }) =>
    request<WhatIfResult>("/sandbox/what-if", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  taxEstimate: (params?: { accountType?: "ASK" | "REGULAR"; withdrawal?: number }) => {
    const search = new URLSearchParams();
    if (params?.accountType) search.set("account_type", params.accountType);
    if (params?.withdrawal !== undefined) search.set("withdrawal", String(params.withdrawal));
    const query = search.toString();
    return request<TaxEstimate>(`/tax/estimate${query ? `?${query}` : ""}`);
  },
  projectionsIncome: (payload: Partial<IncomeProjectionRequest> = {}) =>
    request<IncomeProjection>("/projections/income", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  projectionsFan: (payload: Partial<FanRequest> = {}) =>
    request<FanChart>("/projections/fan", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  goalProjection: (goalId?: number) =>
    request<GoalProjection>(`/projections/goal${goalId ? `?goal_id=${goalId}` : ""}`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  goals: () => request<Goal[]>("/goals"),
  createGoal: (payload: Record<string, unknown>) =>
    request<Goal>("/goals", { method: "POST", body: JSON.stringify(payload) }),
  updateGoal: (id: number, payload: Record<string, unknown>) =>
    request<Goal>(`/goals/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteGoal: (id: number) => request<{ deleted: number }>(`/goals/${id}`, { method: "DELETE" }),
  journal: (params?: { limit?: number; tag?: string }) => {
    const search = new URLSearchParams();
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.tag) search.set("tag", params.tag);
    const query = search.toString();
    return request<JournalEntry[]>(`/journal${query ? `?${query}` : ""}`);
  },
  searchJournal: (q: string) =>
    request<JournalEntry[]>(`/journal/search?q=${encodeURIComponent(q)}`),
  createJournal: (payload: {
    title: string;
    body?: string;
    tags?: string[];
    date?: string;
    linked_suggestion_id?: number;
  }) =>
    request<JournalEntry>("/journal", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateJournal: (id: number, payload: Record<string, unknown>) =>
    request<JournalEntry>(`/journal/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteJournal: (id: number) =>
    request<{ deleted: number }>(`/journal/${id}`, { method: "DELETE" }),
  pinnedFacts: () => request<PinnedFact[]>("/pinned-facts"),
  createPinnedFact: (payload: { key: string; value: string }) =>
    request<PinnedFact>("/pinned-facts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePinnedFact: (id: number, payload: Record<string, unknown>) =>
    request<PinnedFact>(`/pinned-facts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deletePinnedFact: (id: number) =>
    request<{ deleted: number }>(`/pinned-facts/${id}`, { method: "DELETE" }),
  assistantStatus: () => request<AssistantStatus>("/assistant/status"),
  assistantConversations: (limit = 40) =>
    request<AssistantConversation[]>(`/assistant/conversations?limit=${limit}`),
  assistantConversation: (id: number) =>
    request<AssistantConversationDetail>(`/assistant/conversations/${id}`),
  updateAssistantConversation: (id: number, payload: { title?: string; archived?: boolean }) =>
    request<AssistantConversation>(`/assistant/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteAssistantConversation: (id: number) =>
    request<{ deleted: number }>(`/assistant/conversations/${id}`, { method: "DELETE" }),
  assistantContextPreview: (payload: AssistantChatRequest) =>
    request<Record<string, unknown>>("/assistant/context-preview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  assistantRegenerate: (
    conversationId: number,
    handler: AssistantStreamHandler,
    signal?: AbortSignal,
  ) => streamSSE(`/assistant/conversations/${conversationId}/regenerate`, {}, handler, signal),
  assistantChat: (
    payload: AssistantChatRequest,
    handler: AssistantStreamHandler,
    signal?: AbortSignal,
  ) => streamSSE("/assistant/chat", payload as Record<string, unknown>, handler, signal),
  historyOverview: (snapshotLimit = 120) =>
    request<HistoryOverview>(`/history/overview?snapshot_limit=${snapshotLimit}`),
  historySnapshots: (params?: { limit?: number; kind?: "EVENT" | "MONTHLY" }) => {
    const search = new URLSearchParams();
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.kind) search.set("kind", params.kind);
    const query = search.toString();
    return request<HistorySnapshots>(`/history/snapshots${query ? `?${query}` : ""}`);
  },
  historySummary: (asOf: string) =>
    request<HistorySummary>(`/history/summary?as_of=${encodeURIComponent(asOf)}`),
  historyScorecard: (limit = 20) =>
    request<HistoryScorecard[]>(`/history/scorecard?limit=${limit}`),
  backups: () => request<BackupFile[]>("/backups"),
  createBackup: () => request<BackupFile>("/backups", { method: "POST" }),
  restoreBackup: (filename: string) =>
    request<{
      restored: string;
      safety_backup: string;
      message: string;
      restart_recommended: string;
    }>("/backups/restore", {
      method: "POST",
      body: JSON.stringify({ filename, confirm: true }),
    }),
  assistantMonthlyReview: (
    payload: { page_context?: string | null },
    handler: AssistantStreamHandler,
    signal?: AbortSignal,
  ) => streamSSE("/assistant/monthly-review", payload as Record<string, unknown>, handler, signal),
};

export type NordnetPreview = {
  format: "nordnet";
  filename: string;
  portfolio: string | null;
  account: { id: number; name: string } | null;
  rows: number;
  new: number;
  already_imported: number;
  first_import: boolean;
  manual_count: number;
  date_from: string | null;
  date_to: string | null;
  by_type: Record<string, number>;
  cash: {
    opening: string | null;
    replayed: string | null;
    nordnet: string | null;
    matches: boolean;
  };
  holdings: {
    isin: string;
    name: string;
    quantity: string;
    nordnet_quantity: string | null;
    matches: boolean;
  }[];
  holdings_match: boolean;
  instruments: {
    isin: string | null;
    name: string | null;
    known: boolean;
    ticker: string | null;
  }[];
  problems: string[];
  warnings: string[];
  recent: {
    date: string;
    type: string;
    name: string | null;
    quantity: string | null;
    amount: string | null;
  }[];
};

export type NordnetCommit = {
  batch_id: number;
  account: { id: number; name: string };
  imported: number;
  skipped: number;
  removed_manual: number;
  backup: string | null;
  new_instruments: { ticker: string; name: string }[];
  cash: { nordnet: string | null; matches: boolean };
  note: string | null;
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
