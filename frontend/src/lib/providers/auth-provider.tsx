"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authApi } from "@/lib/api/endpoints";
import {
  getAccessToken,
  refreshSession,
  setAccessToken,
} from "@/lib/api/client";
import type { LoginInput, MeResponse, RegisterInput } from "@/lib/api/types";

type Status = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  status: Status;
  me: MeResponse | null;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  /** Accepts an invite link, signs in and opens the organisation just joined. */
  acceptInvitation: (input: { token: string; password: string; fullName?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  reloadMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The last profile seen on this device. A reload renders the workspace from it at once while
 * the session refresh runs; if the refresh fails the user is signed out as before.
 */
const ME_CACHE_KEY = "lf:me";

function readCachedMe(): MeResponse | null {
  try {
    const raw = window.localStorage.getItem(ME_CACHE_KEY);
    return raw ? (JSON.parse(raw) as MeResponse) : null;
  } catch {
    return null;
  }
}

function writeCachedMe(me: MeResponse | null): void {
  try {
    if (me) window.localStorage.setItem(ME_CACHE_KEY, JSON.stringify(me));
    else window.localStorage.removeItem(ME_CACHE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the cache is only a speed-up.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<MeResponse | null>(null);

  const loadMe = useCallback(async () => {
    const response = await authApi.me();
    writeCachedMe(response);
    setMe(response);
    setStatus("authenticated");
    return response;
  }, []);

  // A reload keeps the refresh cookie, not the access token.
  useEffect(() => {
    let cancelled = false;
    const cached = getAccessToken() ? null : readCachedMe();
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
      setMe(cached);
      setStatus("authenticated");
    }
    (async () => {
      try {
        const token = getAccessToken() ?? (await refreshSession());
        if (!token) {
          if (!cancelled) {
            writeCachedMe(null);
            setMe(null);
            setStatus("unauthenticated");
          }
          return;
        }
        const response = await authApi.me();
        if (cancelled) return;
        writeCachedMe(response);
        setMe(response);
        setStatus("authenticated");
      } catch {
        if (!cancelled) {
          setAccessToken(null);
          writeCachedMe(null);
          setMe(null);
          setStatus("unauthenticated");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onSignedOut = () => {
      setAccessToken(null);
      writeCachedMe(null);
      setMe(null);
      setStatus("unauthenticated");
    };
    window.addEventListener("lf:signed-out", onSignedOut);
    return () => window.removeEventListener("lf:signed-out", onSignedOut);
  }, []);

  const signIn = useCallback(
    async (input: LoginInput) => {
      const tokens = await authApi.login(input);
      setAccessToken(tokens.accessToken);
      try {
        await loadMe();
      } catch (error) {
        setAccessToken(null);
        throw error;
      }
    },
    [loadMe],
  );

  const signUp = useCallback(
    async (input: RegisterInput) => {
      const tokens = await authApi.register(input);
      setAccessToken(tokens.accessToken);
      try {
        await loadMe();
      } catch (error) {
        setAccessToken(null);
        throw error;
      }
    },
    [loadMe],
  );

  const acceptInvitation = useCallback(
    async (input: { token: string; password: string; fullName?: string }) => {
      const result = await authApi.acceptInvitation(input);
      setAccessToken(result.accessToken);
      try {
        window.localStorage.setItem("lf.org", result.organisationId);
      } catch {
        // Without storage the first organisation opens instead.
      }
      try {
        await loadMe();
      } catch (error) {
        setAccessToken(null);
        throw error;
      }
    },
    [loadMe],
  );

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // The session may already be gone; clearing locally is enough.
    }
    setAccessToken(null);
    writeCachedMe(null);
    setMe(null);
    setStatus("unauthenticated");
  }, []);

  const reloadMe = useCallback(async () => {
    await loadMe();
  }, [loadMe]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, me, signIn, signUp, acceptInvitation, signOut, reloadMe }),
    [status, me, signIn, signUp, acceptInvitation, signOut, reloadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
