"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, CornerDownLeft, Plus, Search } from "lucide-react";
import { NAV_GROUPS, QUICK_LINKS } from "./nav-items";
import { useOrg } from "@/lib/providers/org-provider";
import { useAuth } from "@/lib/providers/auth-provider";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

interface Command {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  hint?: string;
  run: () => void;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { can, entities, entity, setEntity } = useOrg();
  const { signOut } = useAuth();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };
    const nav = NAV_GROUPS.flatMap((group) =>
      group.items
        .filter((item) => !item.permission || can(item.permission))
        .map((item) => ({
          id: item.href,
          label: item.label,
          group: group.label,
          icon: item.icon,
          run: go(item.href),
        })),
    );
    const quick = [
      { ...QUICK_LINKS[0], id: "q-tb", group: "Reports" },
      { ...QUICK_LINKS[1], id: "q-gl", group: "Reports" },
      {
        id: "q-new-transaction",
        label: "Record a transaction",
        href: "/transactions?new=1",
        icon: Plus,
        group: "Actions",
      },
      {
        id: "q-new-journal",
        label: "Write a journal",
        href: "/accounting/journals?new=1",
        icon: Plus,
        group: "Actions",
      },
      {
        id: "q-new-invoice",
        label: "Create an invoice",
        href: "/sales/invoices?new=1",
        icon: Plus,
        group: "Actions",
      },
    ].map((item) => ({
      id: item.id,
      label: item.label,
      group: item.group,
      icon: item.icon,
      run: go(item.href),
    }));
    const company = entities
      .filter((item) => item.id !== entity?.id)
      .map((item) => ({
        id: `entity-${item.id}`,
        label: `Switch to ${item.name}`,
        group: "Companies",
        icon: Building2,
        run: () => {
          setEntity(item.id);
          onClose();
        },
      }));
    return [...quick, ...nav, ...company, {
      id: "sign-out",
      label: "Sign out",
      group: "Account",
      icon: CornerDownLeft,
      run: () => {
        onClose();
        void signOut();
      },
    }];
  }, [can, entities, entity, onClose, router, setEntity, signOut]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands.slice(0, 12);
    return commands.filter((command) =>
      `${command.label} ${command.group}`.toLowerCase().includes(needle),
    );
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const move = (delta: number) => {
    if (!filtered.length) return;
    setActive((current) => (current + delta + filtered.length) % filtered.length);
  };

  const runActive = () => {
    filtered[active]?.run();
  };

  let lastGroup = "";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]">
      <div className="absolute inset-0 bg-[rgba(8,13,11,0.4)] backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="animate-pop relative w-full max-w-lg overflow-hidden rounded-[16px] border border-line bg-elevated shadow-pop"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                move(1);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                move(-1);
              } else if (event.key === "Enter") {
                event.preventDefault();
                runActive();
              }
            }}
            placeholder="Jump to a page or action…"
            className="h-12 w-full bg-transparent text-sm text-foreground placeholder:text-faint focus:outline-none"
          />
          <kbd className="rounded-[5px] border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-faint">esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-muted">Nothing matches “{query}”.</p>
          ) : (
            filtered.map((command, index) => {
              const header = command.group !== lastGroup ? command.group : null;
              lastGroup = command.group;
              const Icon = command.icon;
              return (
                <div key={command.id}>
                  {header ? (
                    <p className="px-2.5 pb-1 pt-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
                      {header}
                    </p>
                  ) : null}
                  <button
                    onMouseEnter={() => setActive(index)}
                    onClick={() => command.run()}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] transition-colors",
                      index === active ? "bg-primary-soft text-primary" : "text-foreground hover:bg-surface-2",
                    )}
                  >
                    <Icon className={cn("size-4 shrink-0", index === active ? "text-primary" : "text-faint")} />
                    <span className="min-w-0 flex-1 truncate">{command.label}</span>
                    {index === active ? <ArrowRight className="size-3.5 text-primary/70" /> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center justify-between border-t border-line bg-surface-2/60 px-4 py-2 text-[11px] text-faint">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-line bg-surface px-1 py-0.5">↑</kbd>
            <kbd className="rounded border border-line bg-surface px-1 py-0.5">↓</kbd>
            to move
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-line bg-surface px-1 py-0.5">↵</kbd>
            to open
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
