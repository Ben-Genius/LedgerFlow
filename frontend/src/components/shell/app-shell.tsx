"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Command,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { NAV_GROUPS } from "./nav-items";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { CommandPalette } from "./command-palette";
import { useOrg } from "@/lib/providers/org-provider";
import { useAuth } from "@/lib/providers/auth-provider";
import { useTheme } from "@/lib/providers/theme-provider";
import { Avatar, Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Brand({
  compact = false,
  inverted = false,
}: {
  compact?: boolean;
  inverted?: boolean;
}) {
  return (
    <span className="group flex items-center gap-2.5">
      <span
        className={cn(
          "relative flex size-8 items-center justify-center overflow-hidden rounded-[9px] shadow-sm",
          inverted ? "bg-white text-[#0b1511]" : "bg-foreground text-background",
        )}
      >
        <BookOpen className="size-4" strokeWidth={2.2} />
        <span className={cn("absolute inset-x-0 bottom-0 h-[3px]", inverted ? "bg-[#4fd1a5]" : "bg-primary")} />
      </span>
      {!compact ? (
        <span className={cn("text-[15px] font-semibold tracking-[-0.02em]", inverted && "text-white")}>
          Ledger<span className={inverted ? "text-[#4fd1a5]" : "text-primary"}>Flow</span>
        </span>
      ) : null}
    </span>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const { me, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const user = me?.user;

  return (
    <Menu
      align="right"
      panelClassName="w-60"
      trigger={
        <button
          className={cn(
            "flex w-full items-center gap-2.5 rounded-[10px] px-1.5 py-1.5 text-left transition-colors hover:bg-surface-2",
            compact && "w-auto",
          )}
        >
          <Avatar name={user?.fullName ?? "User"} size="sm" />
          {!compact ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium leading-4">{user?.fullName}</span>
              <span className="block truncate text-[11px] leading-4 text-faint">{user?.email}</span>
            </span>
          ) : null}
        </button>
      }
    >
      <MenuLabel>{user?.fullName}</MenuLabel>
      <MenuItem icon={<Settings className="size-3.5" />} onClick={() => {}}>
        <Link href="/settings">Settings</Link>
      </MenuItem>
      <MenuItem icon={theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />} onClick={toggle}>
        {theme === "dark" ? "Light appearance" : "Dark appearance"}
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<LogOut className="size-3.5" />} danger onClick={() => void signOut()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useOrg();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between px-4 pb-3 pt-4">
        <Link href="/dashboard" aria-label="LedgerFlow home">
          <Brand />
        </Link>
        {onNavigate ? (
          <button
            onClick={onNavigate}
            aria-label="Close navigation"
            className="rounded-[8px] p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="px-3 pb-3">
        <WorkspaceSwitcher />
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.permission || can(item.permission));
          if (!items.length) return null;
          return (
            <div key={group.label} className="mb-4 last:mb-0">
              <p className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-[0.09em] text-faint">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active =
                    pathname === item.href ||
                    (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        className={cn(
                          "group flex items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-[13px] transition-colors",
                          active
                            ? "bg-primary-soft font-medium text-primary"
                            : "text-muted hover:bg-surface-2 hover:text-foreground",
                        )}
                      >
                        <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-faint group-hover:text-muted")} />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-line p-3">
        <UserMenu />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useAuth();
  const { can, entity, ready } = useOrg();
  const { theme, toggle } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/sign-in");
  }, [status, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (status !== "authenticated") {
    return (
      <div className="app-canvas flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Brand />
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-line-strong border-t-primary" />
          <p className="text-[12px] text-muted">Opening your workspace…</p>
        </div>
      </div>
    );
  }

  const current =
    NAV_GROUPS.flatMap((g) => g.items).find(
      (item) =>
        pathname === item.href ||
        (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)),
    ) ?? null;

  return (
    <div className="app-canvas min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-surface/85 backdrop-blur-xl lg:block">
        <SidebarBody />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="animate-fade absolute inset-0 bg-[rgba(8,13,11,0.4)] backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="animate-rise relative h-full w-[86%] max-w-[300px] border-r border-line bg-surface shadow-pop">
            <SidebarBody onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <header className="glass sticky top-0 z-20 border-b border-line">
          <div className="flex h-14 items-center gap-2 px-3 sm:px-5">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-[8px] p-2 text-muted transition-colors hover:bg-surface-2 hover:text-foreground lg:hidden"
            >
              <MenuIcon className="size-4.5" />
            </button>

            <div className="hidden min-w-0 items-center gap-2 text-[13px] text-muted sm:flex">
              <span className="max-w-40 truncate">{entity?.name ?? "Workspace"}</span>
              <span className="text-faint">/</span>
              <span className="truncate font-medium text-foreground">{current?.label ?? "Overview"}</span>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                onClick={() => setPaletteOpen(true)}
                className="hidden h-8 items-center gap-2 rounded-[8px] border border-line bg-surface/70 pl-2.5 pr-1.5 text-[12px] text-faint transition-colors hover:border-line-strong hover:text-muted sm:flex"
              >
                <Search className="size-3.5" />
                <span>Search</span>
                <kbd className="ml-3 flex items-center gap-0.5 rounded-[4px] border border-line bg-surface-2 px-1 py-0.5 text-[10px]">
                  <Command className="size-2.5" />K
                </kbd>
              </button>
              <button
                onClick={() => setPaletteOpen(true)}
                aria-label="Search"
                className="rounded-[8px] p-2 text-muted hover:bg-surface-2 hover:text-foreground sm:hidden"
              >
                <Search className="size-4.5" />
              </button>
              <button
                onClick={toggle}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                className="rounded-[8px] p-2 text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
              {can("transactions.create") && ready ? (
                <Button size="sm" variant="primary" className="ml-1 hidden sm:inline-flex" onClick={() => router.push("/transactions?new=1")}>
                  <Plus className="size-3.5" />
                  New entry
                </Button>
              ) : null}
              <div className="lg:hidden">
                <UserMenu compact />
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
