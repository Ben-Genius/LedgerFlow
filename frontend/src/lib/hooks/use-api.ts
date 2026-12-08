"use client";

import useSWR, { type SWRConfiguration } from "swr";
import { api } from "@/lib/api/client";
import { useOrg } from "@/lib/providers/org-provider";

/**
 * Reads a tenant-scoped path for the active organisation. The organisation is
 * part of the cache key, so switching organisations never shows stale data.
 */
export function useApi<T>(
  path: string | null,
  config?: SWRConfiguration<T, unknown>,
) {
  const { organisation } = useOrg();
  const key: readonly [string, string] | null =
    organisation && path ? [path, organisation.id] : null;
  return useSWR<T, unknown, typeof key>(
    key,
    ([requestPath, organisationId]) =>
      api<T>(requestPath, { organisationId }),
    config,
  );
}

export function errorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}
