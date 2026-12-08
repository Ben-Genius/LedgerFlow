"use client";

import { useMemo, useState } from "react";

/**
 * Client-side paging for lists the API returns whole. Changing `resetKey` (e.g. a filter or search term)
 * jumps back to page 1; the page is also clamped if the list shrinks under it.
 */
export function usePaged<T>(items: T[], pageSize: number, resetKey: unknown = null) {
  const [state, setState] = useState({ page: 1, key: resetKey });
  const requested = Object.is(state.key, resetKey) ? state.page : 1;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(requested, pages);
  const pageItems = useMemo(() => items.slice((page - 1) * pageSize, page * pageSize), [items, page, pageSize]);
  return {
    page,
    pageSize,
    total: items.length,
    items: pageItems,
    setPage: (next: number) => setState({ page: next, key: resetKey }),
  };
}
