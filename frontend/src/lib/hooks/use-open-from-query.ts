"use client";

import { useCallback, useEffect, useState } from "react";

export const NEW_EVENT = "lf:new";

/**
 * Opens a panel when the URL carries `?new=1`, and cleans the query when the
 * panel closes. Reading `window.location` avoids a Suspense boundary around
 * `useSearchParams` on these client-rendered pages.
 */
export function useOpenFromQuery(): [boolean, () => void, (open: boolean) => void] {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("new") === "1") {
      setOpen(true);
    }
    // The Create menu asks the current page directly when it is already showing.
    const onNew = () => setOpen(true);
    window.addEventListener(NEW_EVENT, onNew);
    return () => window.removeEventListener(NEW_EVENT, onNew);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("new");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  return [open, close, setOpen];
}
