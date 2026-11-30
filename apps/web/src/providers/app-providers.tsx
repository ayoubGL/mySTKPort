"use client";

import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Toaster } from "sonner";

import { AuthGate } from "@/providers/auth-gate";
import { PrivacyProvider } from "@/providers/privacy-provider";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <AuthGate>
          <PrivacyProvider>
            <TooltipPrimitive.Provider delayDuration={220} skipDelayDuration={100}>
              <MotionConfig reducedMotion="user">{children}</MotionConfig>
              <Toaster
                position="bottom-right"
                closeButton
                toastOptions={{
                  style: {
                    background: "var(--card)",
                    color: "var(--fg)",
                    border: "1px solid var(--border)",
                    borderRadius: "16px",
                    boxShadow: "var(--shadow-float)",
                  },
                }}
              />
            </TooltipPrimitive.Provider>
          </PrivacyProvider>
        </AuthGate>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
