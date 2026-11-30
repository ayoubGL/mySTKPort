"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, KeyRound, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { CompassMark } from "@/components/common/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage, type AuthStatus } from "@/lib/api";

const AUTH_KEY = "auth:status";

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div className="pointer-events-none absolute inset-0 opacity-70 [background-image:radial-gradient(50rem_32rem_at_100%_-5%,var(--glow),transparent_60%),radial-gradient(38rem_26rem_at_-10%_105%,color-mix(in_srgb,var(--gold)_8%,transparent),transparent_65%)]" />
      <div className="relative w-full max-w-[25rem]">{children}</div>
    </div>
  );
}

function Brand() {
  return (
    <div className="mb-7 flex items-center justify-center gap-2.5">
      <span className="flex size-10 items-center justify-center rounded-[13px] bg-sidebar text-[#d7f1e2] shadow-soft">
        <CompassMark size={23} />
      </span>
      <span>
        <span className="block text-[15px] font-semibold tracking-[-0.025em] text-foreground">
          Dividend Compass
        </span>
        <span className="mt-0.5 block text-[8.5px] font-semibold uppercase tracking-[0.17em] text-muted-2">
          Private portfolio
        </span>
      </span>
    </div>
  );
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: [AUTH_KEY],
    queryFn: api.authStatus,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  useEffect(() => {
    function onRequired() {
      api.clearAuthToken();
      queryClient.setQueryData<AuthStatus>([AUTH_KEY], {
        required: true,
        unlocked: false,
        message: "The local session expired or the password changed.",
      });
    }
    window.addEventListener("compass:auth-required", onRequired);
    return () => window.removeEventListener("compass:auth-required", onRequired);
  }, [queryClient]);

  async function unlock() {
    if (!password) {
      setError("Enter the local app password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.login(password);
      if (result.token) {
        api.setAuthToken(result.token);
        queryClient.setQueryData<AuthStatus>([AUTH_KEY], {
          required: true,
          unlocked: true,
          message: result.message,
        });
        setPassword("");
      } else {
        await statusQuery.refetch();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (statusQuery.isPending) {
    return (
      <AuthShell>
        <div className="flex flex-col items-center text-center">
          <Brand />
          <div className="flex size-11 items-center justify-center rounded-2xl border border-border bg-card shadow-soft">
            <LoaderCircle className="size-4 animate-spin text-accent" />
          </div>
          <h1 className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-foreground">
            Opening the local workspace
          </h1>
          <p className="mt-1.5 text-[11px] text-muted">Checking the local API and private data.</p>
        </div>
      </AuthShell>
    );
  }

  if (statusQuery.isError) {
    return (
      <AuthShell>
        <div className="text-center">
          <Brand />
          <div className="rounded-3xl border border-border bg-card p-6 shadow-float">
            <div className="mx-auto flex size-11 items-center justify-center rounded-2xl border border-danger/20 bg-danger-soft text-danger">
              <LockKeyhole className="size-5" />
            </div>
            <h1 className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-foreground">
              The local API is not reachable
            </h1>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              {errorMessage(statusQuery.error)}
            </p>
            <Button className="mt-4" variant="secondary" onClick={() => void statusQuery.refetch()}>
              Retry connection
            </Button>
            <p className="mt-4 font-mono text-[9.5px] text-muted-2">make dev · API on 127.0.0.1:8000</p>
          </div>
        </div>
      </AuthShell>
    );
  }

  const status = statusQuery.data;
  if (!status?.required || status.unlocked) {
    return <>{children}</>;
  }

  return (
    <AuthShell>
      <div>
        <Brand />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void unlock();
          }}
          className="rounded-[28px] border border-border bg-card p-6 shadow-float sm:p-7"
        >
          <div className="flex size-11 items-center justify-center rounded-2xl border border-accent/15 bg-accent-soft text-accent">
            <KeyRound className="size-5" />
          </div>
          <h1 className="mt-4 font-display text-[30px] font-medium leading-tight tracking-[-0.035em] text-foreground">
            Unlock this local workspace
          </h1>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            An app password is configured in your local <span className="font-mono">.env</span>.
            It is checked only by the API on this machine. It is not your Nordnet or BankID
            password.
          </p>
          <div className="mt-5">
            <label
              htmlFor="app-password"
              className="mb-1.5 block text-[11px] font-medium text-foreground-soft"
            >
              App password
            </label>
            <Input
              id="app-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError(null);
              }}
              placeholder="Local app password"
              className="h-11"
            />
            {error ? <p className="mt-1.5 text-[10.5px] text-danger">{error}</p> : null}
          </div>
          <Button type="submit" className="mt-4 w-full" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
            Unlock workspace
          </Button>
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-surface/50 px-3 py-2.5 text-[9px] leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-accent" />
            The password is sent only to your local API over 127.0.0.1. The derived token is kept
            in this browser’s local storage. Clear your browser storage to forget it.
          </div>
        </form>
        <p className="mt-4 text-center text-[8.5px] leading-relaxed text-muted-2">
          Optional password. Local-first. No broker credentials are ever collected.
        </p>
      </div>
    </AuthShell>
  );
}
