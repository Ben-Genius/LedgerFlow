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
    <span className={cn("flex items-center gap-2", inverted ? "text-chrome-foreground" : "text-foreground")}>
      <span
        aria-hidden
        className={cn(
          "grid size-6 place-items-center border-y-2 font-serif text-[14px] font-bold leading-none",
          inverted ? "border-chrome-foreground/70" : "border-foreground",
        )}
      >
        L
      </span>
      {!compact ? <span className="font-serif text-[18px] font-semibold tracking-[0.005em]">LedgerFlow</span> : null}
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
        <Button size="sm" variant="inverse" className="ml-1">
          <Plus className="size-3.5" />
          <span className="hidden sm:inline">Create</span>
          <ChevronDown className="hidden size-3 opacity-70 sm:block" />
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
          className="flex items-center gap-2 rounded-[3px] px-1.5 py-1 text-left text-chrome-foreground transition-colors hover:bg-chrome-2"
        >
          <Avatar name={user?.fullName ?? "User"} size="sm" />
          {!compact ? (
            <span className="hidden min-w-0 max-w-36 xl:block">
              <span className="block truncate text-[12.5px] font-medium leading-4">{user?.fullName}</span>
              <span className="block truncate text-[11px] leading-4 text-chrome-muted">{user?.email}</span>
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
      <div className="flex items-center justify-between px-4 pb-2 pt-3 lg:hidden">
        <Link href="/dashboard" aria-label="LedgerFlow home">
          <Brand />
        </Link>
        {onNavigate ? (
          <button
            onClick={onNavigate}
            aria-label="Close navigation"
            className="rounded-[4px] p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="border-b border-line px-3 py-3">
        <WorkspaceSwitcher />
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto py-3">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.permission || can(item.permission));
          if (!items.length) return null;
          return (
            <div key={group.label} className="mb-3 last:mb-0">
              <p className="mb-0.5 px-5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-faint">
                {group.label}
              </p>
              <ul>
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
                          "group flex items-center gap-2.5 border-l-[3px] py-1.5 pl-[17px] pr-3 text-[13.5px] transition-colors",
                          active
                            ? "border-primary bg-primary-soft font-semibold text-primary"
                            : "border-transparent text-muted hover:bg-surface-2 hover:text-foreground",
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
    </div>
  );
}

/** Shown while a page that reads request-time values (today's date) streams in. Must be static. */
function PageFallback() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="skeleton h-9 w-64 rounded-[4px]" />
      <div className="skeleton h-40 rounded-[4px]" />
      <div className="skeleton h-64 rounded-[4px]" />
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

  return (
    <div className="app-canvas min-h-screen">
      <header className="fixed inset-x-0 top-0 z-40 bg-chrome text-chrome-foreground">
        <div className="flex h-12 items-center gap-2 px-2 sm:px-4">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="rounded-[3px] p-2 text-chrome-muted transition-colors hover:bg-chrome-2 hover:text-chrome-foreground lg:hidden"
          >
            <MenuIcon className="size-4.5" />
          </button>
          <Link href="/dashboard" aria-label="LedgerFlow home" className="lg:w-[236px]">
            <Brand inverted />
          </Link>

          <div className="hidden min-w-0 items-center gap-2 text-[13px] text-chrome-muted md:flex">
            <span className="max-w-48 truncate">{entity?.name ?? "Workspace"}</span>
            <span aria-hidden>›</span>
            <span className="truncate font-medium text-chrome-foreground">{current?.label ?? "Overview"}</span>
          </div>

          <div className="ml-auto flex items-center gap-1">
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden h-8 w-56 items-center gap-2 rounded-[3px] bg-chrome-2 px-2.5 text-[12.5px] text-chrome-muted transition-colors hover:text-chrome-foreground md:flex"
            >
              <Search className="size-3.5" />
              <span>Search or jump to…</span>
              <kbd className="ml-auto flex items-center gap-0.5 text-[10.5px]">
                <Command className="size-2.5" />K
              </kbd>
            </button>
            <button
              onClick={() => setPaletteOpen(true)}
              aria-label="Search"
              className="rounded-[3px] p-2 text-chrome-muted hover:bg-chrome-2 hover:text-chrome-foreground md:hidden"
            >
              <Search className="size-4.5" />
            </button>
            <button
              onClick={toggle}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="rounded-[3px] p-2 text-chrome-muted transition-colors hover:bg-chrome-2 hover:text-chrome-foreground"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <CreateMenu />
            <UserMenu />
          </div>
        </div>
      </header>

      <aside className="fixed bottom-0 left-0 top-12 z-30 hidden w-[252px] border-r border-line bg-surface lg:block">
        <SidebarBody />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="animate-fade absolute inset-0 bg-[rgba(7,11,20,0.45)]"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="animate-rise relative h-full w-[86%] max-w-[300px] border-r border-line bg-surface shadow-pop">
            <SidebarBody onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="pt-12 lg:pl-[252px]">
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          {page}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
