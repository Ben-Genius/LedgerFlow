"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  Command,
  FileText,
  FolderKanban,
  ReceiptText,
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
import { NEW_EVENT } from "@/lib/hooks/use-open-from-query";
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
    <span className={cn("flex items-center gap-2.5", inverted ? "text-ink-foreground" : "text-foreground")}>
      <span
        aria-hidden
        className="grid size-9 place-items-center rounded-lg bg-primary font-display text-[17px] font-semibold leading-none text-white"
      >
        L
      </span>
      {!compact ? <span className="font-display text-[19px] font-semibold tracking-[-0.03em]">LedgerFlow</span> : null}
    </span>
  );
}

const CREATE_ACTIONS = [
  { label: "Transaction", hint: "Money in, out or a transfer", href: "/transactions", icon: ArrowLeftRight, permission: "transactions.create" },
  { label: "Invoice", hint: "Bill a customer", href: "/sales/invoices", icon: FileText, permission: "receivables.manage" },
  { label: "Supplier bill", hint: "Record what you owe", href: "/purchases/bills", icon: ReceiptText, permission: "payables.manage" },
  { label: "Project", hint: "Track profit on a job", href: "/projects", icon: FolderKanban, permission: "projects.manage" },
  { label: "Journal", hint: "Manual ledger entry", href: "/accounting/journals", icon: BookOpen, permission: "accounting.manage" },
] as const;

/** One place to start any record: opens the page's own form, in place when already there. */
function CreateMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const { can, ready } = useOrg();
  const actions = CREATE_ACTIONS.filter((action) => can(action.permission));
  if (!ready || actions.length === 0) return null;

  function start(href: string) {
    if (pathname === href) window.dispatchEvent(new Event(NEW_EVENT));
    else router.push(`${href}?new=1`);
  }

  return (
    <Menu
      align="right"
      panelClassName="w-64"
      trigger={
        <Button variant="primary" className="max-sm:size-10 max-sm:px-0">
          <Plus className="size-4" />
          <span className="hidden sm:inline">Create</span>
          <ChevronDown className="hidden size-3.5 opacity-60 sm:block" />
        </Button>
      }
    >
      <MenuLabel>Create new</MenuLabel>
      {actions.map((action) => (
        <MenuItem key={action.href} icon={<action.icon className="size-3.5" />} onClick={() => start(action.href)}>
          <span className="flex flex-col">
            <span>{action.label}</span>
            <span className="text-[11px] text-faint">{action.hint}</span>
          </span>
        </MenuItem>
      ))}
    </Menu>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { me, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const user = me?.user;

  return (
    <Menu
      align="right"
      panelClassName="w-60"
      trigger={
        <button
          aria-label="Account"
          className="flex items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-surface xl:pr-4"
        >
          <Avatar name={user?.fullName ?? "User"} />
          {!compact ? (
            <span className="hidden min-w-0 max-w-40 xl:block">
              <span className="block truncate text-[13.5px] font-medium leading-5">{user?.fullName}</span>
              <span className="block truncate text-[11.5px] leading-4 text-faint">{user?.email}</span>
            </span>
          ) : null}
        </button>
      }
    >
      <MenuLabel>{user?.email ?? user?.fullName}</MenuLabel>
      <MenuItem icon={<Settings className="size-3.5" />} onClick={() => router.push("/settings")}>
        Settings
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
      <div className="flex items-center justify-between px-6 pb-5 pt-6">
        <Link href="/dashboard" aria-label="LedgerFlow home" onClick={onNavigate}>
          <Brand />
        </Link>
        {onNavigate ? (
          <button
            onClick={onNavigate}
            aria-label="Close navigation"
            className="grid size-9 place-items-center rounded-full bg-surface-2 text-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="px-4 pb-3">
        <WorkspaceSwitcher />
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-2">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.permission || can(item.permission));
          if (!items.length) return null;
          return (
            <div key={group.label} className="mb-4 last:mb-0">
              <p className="mb-1 px-4 text-[12px] font-medium text-faint">{group.label}</p>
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
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group flex h-11 items-center gap-3 rounded-lg px-4 text-[14px] transition-colors",
                          active
                            ? "bg-primary font-medium text-white"
                            : "text-muted hover:bg-surface-2 hover:text-foreground",
                        )}
                      >
                        <Icon
                          className={cn("size-[18px] shrink-0", active ? "text-white" : "text-faint group-hover:text-foreground")}
                          strokeWidth={1.75}
                        />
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
    </div>
  );
}

/** Shown while a page that reads request-time values (today's date) streams in. Must be static. */
function PageFallback() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="skeleton h-11 w-72 rounded-lg" />
      <div className="skeleton h-44 rounded-lg" />
      <div className="skeleton h-72 rounded-lg" />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useAuth();
  const { entity } = useOrg();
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

  // The page stays in the tree while the session loads (hidden), so Next.js can prerender and
  // validate it for instant navigation. Pages render nothing useful until a company is loaded.
  const page = <Suspense fallback={<PageFallback />}>{children}</Suspense>;

  if (status !== "authenticated") {
    return (
      <div className="app-canvas flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Brand />
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-line-strong border-t-primary" />
          <p className="text-[12px] text-muted">Opening your workspace…</p>
        </div>
        <div hidden>{page}</div>
      </div>
    );
  }

  const current =
    NAV_GROUPS.flatMap((g) => g.items).find(
      (item) =>
        pathname === item.href ||
        (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)),
    ) ?? null;

  const iconButton =
    "grid size-10 place-items-center rounded-full bg-surface text-muted shadow-[var(--shadow-card)] transition-colors hover:text-foreground";

  return (
    <div className="app-canvas min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-[color:var(--card-border)] bg-surface lg:block">
        <SidebarBody />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="animate-fade absolute inset-0 bg-[rgba(10,10,14,0.38)] backdrop-blur-[3px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="animate-rise relative h-full w-[86%] max-w-[300px] rounded-r-lg bg-surface shadow-pop">
            <SidebarBody onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl">
          <div className="mx-auto flex h-18 w-full max-w-[1440px] items-center gap-2 px-4 sm:px-6 lg:px-8">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className={cn(iconButton, "lg:hidden")}
            >
              <MenuIcon className="size-4.5" />
            </button>
            <Link href="/dashboard" aria-label="LedgerFlow home" className="ml-1 lg:hidden">
              <Brand compact />
            </Link>

            <div className="hidden min-w-0 items-center gap-2 text-[13.5px] text-faint md:flex lg:ml-0 md:ml-2">
              <span className="max-w-48 truncate">{entity?.name ?? "Workspace"}</span>
              <span aria-hidden>/</span>
              <span className="truncate font-medium text-foreground">{current?.label ?? "Overview"}</span>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={() => setPaletteOpen(true)}
                className="hidden h-10 w-64 items-center gap-2.5 rounded-lg bg-surface px-4 text-[13.5px] text-faint shadow-[var(--shadow-card)] transition-colors hover:text-muted md:flex"
              >
                <Search className="size-4" />
                <span>Search or jump to…</span>
                <kbd className="ml-auto flex items-center gap-0.5 rounded-lg bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-muted">
                  <Command className="size-2.5" />K
                </kbd>
              </button>
              <button onClick={() => setPaletteOpen(true)} aria-label="Search" className={cn(iconButton, "md:hidden")}>
                <Search className="size-4.5" />
              </button>
              <button
                onClick={toggle}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                className={iconButton}
              >
                {theme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
              </button>
              <CreateMenu />
              <UserMenu />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-3 sm:px-6 lg:px-8">
          {page}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
