import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { request } from "@/lib/api";

export type IdeaTone = "good" | "ok" | "warn" | "bad" | "muted";

export type Idea = {
  watchlist_id: number;
  ticker: string;
  name: string;
  theme: string;
  currency: string;
  price: string;
  price_date: string | null;
  held: boolean;
  weight: string;
  dividend_yield: string;
  one_year_return: string | null;
  health_status: string;
  score: number;
  verdict: string;
  tone: IdeaTone;
  reasons: string[];
  parts: { quality: number; income: number; trend: number; fit: number };
  income_per_1000_nok: string;
  in_universe: boolean;
};

export type IdeasPick = {
  mode: "keep" | "new";
  headline: string;
  why: string;
  amount_nok: string;
  idea: Idea;
  runner_up: Idea | null;
};

export type IdeasPayload = {
  pick: IdeasPick | null;
  ideas: Idea[];
  themes: string[];
  monthly_budget: string;
  waiting_for_data: number;
  method: string;
};

export type SearchHit = {
  ticker: string;
  name: string;
  exchange: string | null;
  type: string | null;
  tracked: boolean;
};

export type MoneyMonth = {
  month: string;
  tracked: boolean;
  income: string;
  spending: string;
  saved: string;
  savings_rate: string | null;
  categories: Record<string, string>;
  note: string;
  cash_savings: string;
  investments: string;
  wealth: string;
};

export type WealthMeasure = "total" | "cash" | "investing";

export type MoneyGoal = {
  id: string;
  year: number;
  target_wealth: string;
  label: string;
  measure: WealthMeasure;
  current: string;
  pace_per_month: string;
  pace_source: "plan" | "history";
  projected: string | null;
  short_by: string | null;
  months_left: number;
  gap: string;
  needed_per_month: string;
  progress: string;
  status: "reached" | "on_track" | "behind" | "missed";
};

export type MoneyPayload = {
  today: string;
  current_month: string;
  categories: string[];
  start_savings: string;
  start_month: string;
  wealth_now: string;
  investments_now: string;
  cash_savings_now: string;
  wealth_change_12m: string;
  avg_income: string;
  avg_spending: string;
  avg_saved: string;
  savings_rate: string | null;
  suggested_saving: string;
  save_reason: string;
  this_month: {
    month: string;
    tracked: boolean;
    income: string;
    spending: string;
    categories: Record<string, string>;
  };
  months: MoneyMonth[];
  goals: MoneyGoal[];
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const simpleApi = {
  ideas: () => request<IdeasPayload>("/ideas"),
  refreshIdeas: () => request<IdeasPayload>("/ideas/refresh", { method: "POST" }),
  search: (q: string) => request<SearchHit[]>(`/ideas/search?q=${encodeURIComponent(q)}`),
  track: (ticker: string, name?: string) =>
    request<IdeasPayload & { idea: Idea | null }>("/ideas/track", json("POST", { ticker, name })),
  untrack: (id: number) => request<IdeasPayload>(`/ideas/${id}`, { method: "DELETE" }),
  money: () => request<MoneyPayload>("/money"),
  saveMonth: (payload: {
    month: string;
    income: string;
    spending?: string;
    categories?: Record<string, string>;
    note?: string;
  }) => request<MoneyPayload>("/money/month", json("PUT", payload)),
  deleteMonth: (month: string) =>
    request<MoneyPayload>(`/money/month/${month}`, { method: "DELETE" }),
  saveProfile: (payload: { start_savings?: string; start_month?: string }) =>
    request<MoneyPayload>("/money/profile", json("PUT", payload)),
  saveGoal: (payload: {
    year: number;
    target_wealth: string;
    label?: string;
    measure?: WealthMeasure;
    replaces?: string | null;
  }) => request<MoneyPayload>("/money/goal", json("PUT", payload)),
  deleteGoal: (id: string) =>
    request<MoneyPayload>(`/money/goal/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

export const simpleKeys = {
  ideas: ["simple", "ideas"] as const,
  money: ["simple", "money"] as const,
};

export function useIdeas() {
  return useQuery({ queryKey: simpleKeys.ideas, queryFn: simpleApi.ideas, staleTime: 60_000 });
}

export function useMoney() {
  return useQuery({ queryKey: simpleKeys.money, queryFn: simpleApi.money, staleTime: 30_000 });
}

/** Mutations that return a fresh payload write it straight into the cache. */
export function useIdeasMutation<TArgs>(fn: (args: TArgs) => Promise<IdeasPayload>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      client.setQueryData(simpleKeys.ideas, data);
      void client.invalidateQueries({ queryKey: ["portfolio"] });
    },
  });
}

export function useMoneyMutation<TArgs>(fn: (args: TArgs) => Promise<MoneyPayload>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => client.setQueryData(simpleKeys.money, data),
  });
}

// ---------------------------------------------------------------- budget

export type BudgetType = "fixed" | "savings" | "subscription" | "debt" | "other";

export type BudgetMonth = {
  month: string;
  is_past: boolean;
  is_current: boolean;
  starts_on: string;
  pay_overridden: boolean;
  income: string;
  income_overridden: boolean;
  allocated: string;
  leftover: string;
  by_type: Record<BudgetType, string>;
};

export type BudgetCategory = {
  id: string;
  name: string;
  type: BudgetType;
  amount: string;
  start: string | null;
  end: string | null;
  invest: boolean;
  goal_id: string | null;
  target: string | null;
  target_date: string | null;
  start_balance: string;
  debt_balance: string | null;
  values: Record<string, string>;
  overridden: string[];
  goal: {
    saved: string;
    target: string | null;
    eta: string | null;
    progress?: string;
    target_date?: string;
    on_track?: boolean;
    needed_per_month?: string;
  } | null;
  debt: { paid_off_after: string | null; remaining: string | null; frees_per_month: string } | null;
  year_total: string;
};

export type BudgetGoalStatus = "reached" | "on_track" | "behind" | "not_started" | "missed";

export type BudgetGoal = {
  id: string;
  name: string;
  target: string;
  target_date: string | null;
  start_balance: string;
  saved: string;
  progress: string;
  remaining: string;
  planned_per_month: string;
  needed_per_month: string;
  shortfall_per_month: string;
  to_save: string;
  months_left: number;
  first_open_month: string;
  eta: string | null;
  status: BudgetGoalStatus;
  suggestion: string;
  categories: {
    id: string;
    name: string;
    amount: string;
    start: string | null;
    end: string | null;
    in_so_far: string;
  }[];
};

export type GoalInput = {
  id?: string;
  name: string;
  target: string;
  target_date?: string | null;
  start_balance?: string | null;
};

export type BudgetInsight = { tone: "good" | "info" | "warn" | "bad"; title: string; body: string };

export type BudgetPayload = {
  current_month: string;
  today: string;
  payday: number;
  months: BudgetMonth[];
  types: { id: BudgetType; label: string }[];
  income_default: string;
  categories: BudgetCategory[];
  goals: BudgetGoal[];
  insights: BudgetInsight[];
  has_data: boolean;
  checkpoint: {
    month: string;
    date: string;
    balances: Record<string, string>;
    other: string;
    expected: string;
    actual: string;
  } | null;
};

export type CategoryInput = {
  id?: string;
  name: string;
  type: BudgetType;
  amount: string;
  start?: string | null;
  end?: string | null;
  invest?: boolean;
  goal_id?: string | null;
  target?: string | null;
  target_date?: string | null;
  start_balance?: string | null;
  debt_balance?: string | null;
};

export const budgetApi = {
  get: () => request<BudgetPayload>("/budget"),
  saveCategory: (payload: CategoryInput) =>
    request<BudgetPayload>("/budget/category", json("PUT", payload)),
  deleteCategory: (id: string) =>
    request<BudgetPayload>(`/budget/category/${id}`, { method: "DELETE" }),
  saveGoal: (payload: GoalInput) => request<BudgetPayload>("/budget/goal", json("PUT", payload)),
  deleteGoal: (id: string, withCategories = false) =>
    request<BudgetPayload>(`/budget/goal/${id}?with_categories=${withCategories}`, {
      method: "DELETE",
    }),
  addToGoal: (id: string, payload: { amount: string; month: string }) =>
    request<BudgetPayload>(`/budget/goal/${id}/add`, json("POST", payload)),
  setPayday: (payload: { day?: number; month?: string; date?: string | null }) =>
    request<BudgetPayload>("/budget/payday", json("PUT", payload)),
  setCell: (payload: {
    category_id: string;
    month: string;
    amount: string;
    scope: "month" | "onward";
  }) => request<BudgetPayload>("/budget/cell", json("PUT", payload)),
  setMonth: (payload: {
    month: string;
    scope: "month" | "onward";
    cells: { category_id: string; amount: string }[];
  }) => request<BudgetPayload>("/budget/month", json("PUT", payload)),
  setCheckpoint: (payload: { balances: Record<string, string>; other: string }) =>
    request<BudgetPayload>("/budget/checkpoint", json("PUT", payload)),
};

export function useBudget() {
  return useQuery({ queryKey: ["simple", "budget"], queryFn: budgetApi.get, staleTime: 30_000 });
}

export function useBudgetMutation<TArgs>(fn: (args: TArgs) => Promise<BudgetPayload>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      client.setQueryData(["simple", "budget"], data);
      void client.invalidateQueries({ queryKey: simpleKeys.money });
      void client.invalidateQueries({ queryKey: simpleKeys.ideas });
      void client.invalidateQueries({ queryKey: ["simple", "advisor"] });
    },
  });
}

// ---------------------------------------------------------------- advisor

export type AdvisorMessage = {
  kind: "alert" | "nudge" | "reminder" | "tip" | "invest" | "praise";
  tone: "good" | "info" | "warn" | "bad";
  title: string;
  body: string;
  action: string | null;
  href: string | null;
};

export type AdvisorNote = {
  text?: string;
  date?: string;
  model?: string;
  stale?: boolean;
  error?: string;
};

export type AdvisorPayload = {
  greeting: string;
  headline: string;
  messages: AdvisorMessage[];
  quote: { text: string; author: string; source: string };
  ai_available: boolean;
  ai_provider: string | null;
  note: AdvisorNote | null;
};

export const advisorApi = {
  get: () => request<AdvisorPayload>("/advisor"),
  writeNote: () => request<AdvisorNote>("/advisor/note", { method: "POST" }),
};

export function useAdvisor() {
  return useQuery({ queryKey: ["simple", "advisor"], queryFn: advisorApi.get, staleTime: 60_000 });
}
