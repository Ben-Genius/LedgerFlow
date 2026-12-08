"use client";

import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { AuthProvider } from "./auth-provider";
import { OrgProvider } from "./org-provider";
import { ToastProvider } from "./toast-provider";
import { ThemeProvider } from "./theme-provider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SWRConfig
      value={{
        revalidateOnFocus: false,
        revalidateOnReconnect: true,
        keepPreviousData: true,
        shouldRetryOnError: false,
        dedupingInterval: 4000,
      }}
    >
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <OrgProvider>{children}</OrgProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </SWRConfig>
  );
}
