"use client";

import { useQuery } from "@tanstack/react-query";
import { CloudOff, Database, FlaskConical } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { cn, formatDate } from "@/lib/utils";

type DataStatus = {
  demo_mode?: boolean;
  latest_price_date?: string | null;
  providers?: { provider: string; last_success: string | null; last_error: string | null }[];
};

export function DataFreshness({ compact = false }: { compact?: boolean }) {
  const query = useQuery({
    queryKey: ["data", "status"],
    queryFn: () => api.dataStatus() as Promise<DataStatus>,
    staleTime: 60_000,
    retry: 0,
  });

  if (query.isPending) {
    return (
      <span className="hidden items-center gap-1.5 text-[11px] text-muted md:inline-flex">
        <span className="size-1.5 rounded-full bg-muted-2" />
        Checking data
      </span>
    );
  }

  if (query.isError) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-danger">
        <CloudOff className="size-3" />
        API offline
      </span>
    );
  }

  const data = query.data;
  if (data?.demo_mode) {
    return (
      <Tooltip content="You are viewing clearly labelled sample data. Settings → Data explains how to switch to your real portfolio.">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/20 bg-gold-soft px-2.5 py-1 text-[10.5px] font-medium text-gold">
          <FlaskConical className="size-3" />
          Demo data
        </span>
      </Tooltip>
    );
  }

  const failed = data?.providers?.some((provider) => provider.last_error);
  return (
    <Tooltip
      content={
        failed
          ? "A data provider reported an error. Cached prices remain visible; check Settings → Data."
          : "Latest cached market date. Prices refresh on a schedule and on demand."
      }
    >
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-[11px] text-muted",
          compact && "md:hidden",
        )}
      >
        <span className={cn("size-1.5 rounded-full", failed ? "bg-watch" : "bg-healthy")} />
        <Database className="size-3 text-muted-2" />
        {data?.latest_price_date ? `Prices ${formatDate(data.latest_price_date)}` : "No prices yet"}
      </span>
    </Tooltip>
  );
}
