"use client";

/**
 * The one place that talks to the LedgerFlow API.
 *
 * The access token lives in memory only: a reload gets a new one from the
 * httpOnly refresh cookie, so a stolen token cannot be read back out of
 * storage. Every tenant request carries the active organisation in
 * `X-Organisation-Id`.
 */

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

type Json = Record<string, unknown>;

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export type QueryValue = string | number | boolean | null | undefined;

/** Builds `?a=1&b=2`, dropping empty values. */
export function query(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function messageFrom(body: unknown, status: number): string {
  if (body && typeof body === "object" && "message" in body) {
    const message = (body as Json).message;
    if (Array.isArray(message)) return message.join(". ");
    if (typeof message === "string" && message.trim()) return message;
  }
  if (status === 0) return "Cannot reach the LedgerFlow API. Is the backend running?";
  if (status === 401) return "Your session has expired. Sign in again.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 404) return "That record could not be found.";
  if (status >= 500) return "The server ran into a problem. Try again.";
  return `Request failed (${status}).`;
}

async function send(
  path: string,
  init: RequestInit & { json?: unknown },
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: "include",
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch {
    throw new ApiError(messageFrom(null, 0), 0);
  }
}

async function read<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    throw new ApiError(
      messageFrom(body, response.status),
      response.status,
      body,
    );
  }
  return body as T;
}

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers
 * share one request so a burst of 401s cannot start a refresh storm.
 */
export function refreshSession(): Promise<string | null> {
  refreshInFlight ??= (async () => {
    try {
      const response = await send("/auth/refresh", { method: "POST" });
      if (!response.ok) {
        accessToken = null;
        return null;
      }
      const tokens = await read<{ accessToken: string }>(response);
      accessToken = tokens.accessToken;
      return accessToken;
    } catch {
      accessToken = null;
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  organisationId?: string;
  signal?: AbortSignal;
  /** Internal: stops a refreshed request from recursing. */
  retried?: boolean;
}

export async function api<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", json, organisationId, signal, retried } = options;
  // After a reload the page renders from the cached profile while the session refresh runs;
  // wait for it rather than sending a request that is sure to get a 401.
  if (refreshInFlight && !path.startsWith("/auth/")) await refreshInFlight;
  const response = await send(path, {
    method,
    json,
    signal,
    headers: organisationId ? { "X-Organisation-Id": organisationId } : {},
  });

  if (response.status === 401 && !retried && path !== "/auth/refresh") {
    const token = await refreshSession();
    if (token) {
      return api<T>(path, { ...options, retried: true });
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("lf:signed-out"));
    }
  }

  return read<T>(response);
}

/** SWR fetcher that carries the active organisation. */
export function fetcher<T>(organisationId: string) {
  return ([path]: readonly [string]) =>
    api<T>(path, { organisationId });
}
