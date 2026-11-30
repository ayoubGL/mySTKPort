"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  api,
  type PlanRequest,
  type UserSettings,
} from "@/lib/api";

export const queryKeys = {
  meta: ["meta"] as const,
  summary: ["portfolio", "summary"] as const,
  plan: (budget?: number, cash?: number) => ["plan", budget ?? "default", cash ?? 0] as const,
  planHistory: ["plan", "history"] as const,
  settings: ["settings"] as const,
  accounts: ["accounts"] as const,
  dataStatus: ["data", "status"] as const,
  holding: (ticker: string, range: string) => ["holding", ticker, range] as const,
  dividends: ["dividends"] as const,
  transactions: (accountId?: number) => ["transactions", accountId ?? "all"] as const,
  importBatches: ["imports", "batches"] as const,
  watchlist: ["watchlist"] as const,
};

export function useMeta() {
  return useQuery({
    queryKey: queryKeys.meta,
    queryFn: api.meta,
    staleTime: 60_000,
  });
}

export function usePortfolioSummary() {
  return useQuery({
    queryKey: queryKeys.summary,
    queryFn: () => api.summary(),
    staleTime: 30_000,
  });
}

export function useCurrentPlan(options?: { enabled?: boolean; budget?: number; cash?: number }) {
  const payload: Partial<PlanRequest> = {
    ...(options?.budget !== undefined ? { budget_nok: String(options.budget) } : {}),
    ...(options?.cash !== undefined ? { cash_nok: String(options.cash) } : {}),
  };
  return useQuery({
    queryKey: queryKeys.plan(options?.budget, options?.cash),
    queryFn: () => api.generatePlan(payload),
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
    retry: false,
  });
}

export function usePlanHistory() {
  return useQuery({
    queryKey: queryKeys.planHistory,
    queryFn: api.planHistory,
    staleTime: 20_000,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: api.settings,
    staleTime: 60_000,
  });
}

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts,
    queryFn: api.accounts,
    staleTime: 60_000,
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<Record<keyof UserSettings, unknown>>) =>
      api.patchSettings(payload),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.settings, settings);
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta });
    },
  });
}

export function useHoldingDetail(ticker: string, range = "2y") {
  return useQuery({
    queryKey: queryKeys.holding(ticker, range),
    queryFn: () => api.holding(ticker, range),
    staleTime: 30_000,
    enabled: Boolean(ticker),
    placeholderData: (previous) => previous,
  });
}

export function useDividends() {
  return useQuery({
    queryKey: queryKeys.dividends,
    queryFn: api.dividends,
    staleTime: 30_000,
  });
}

export function useTransactions(accountId?: number) {
  return useQuery({
    queryKey: queryKeys.transactions(accountId),
    queryFn: () => api.transactions(accountId),
    staleTime: 20_000,
  });
}

export function useImportBatches() {
  return useQuery({
    queryKey: queryKeys.importBatches,
    queryFn: api.importBatches,
    staleTime: 10_000,
  });
}

export function useWatchlist() {
  return useQuery({
    queryKey: queryKeys.watchlist,
    queryFn: api.watchlist,
    staleTime: 30_000,
  });
}

export function useAddWatchlist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) => api.addWatchlist(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchlist });
    },
  });
}

export function useRemoveWatchlist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.removeWatchlist(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchlist });
    },
  });
}

export function useRefreshData() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.refreshData,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["dividends"] });
      void queryClient.invalidateQueries({ queryKey: ["data"] });
    },
  });
}

export function useFollowSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: number;
      status: "YES" | "NO" | "PARTIAL";
      notes?: string;
    }) => api.setFollowed(id, status, notes),
    onSuccess: (suggestion) => {
      queryClient.setQueryData(queryKeys.plan(undefined, undefined), suggestion);
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
    },
  });
}
