"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Search } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { formatMoney, formatMoneyParts } from "@/lib/format";

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1 text-[11.5px] font-medium uppercase tracking-[0.09em] text-faint">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-serif text-[26px] font-semibold leading-tight sm:text-[30px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {icon ? (
        <div className="mb-4 flex size-11 items-center justify-center rounded-[4px] border border-line bg-surface-2 text-muted">
          {icon}
        </div>
      ) : null}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-sm text-[13px] leading-5 text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        "inline-block size-4 animate-spin rounded-full border-2 border-line-strong border-t-primary",
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-[4px]", className)} />;
}

export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-medium text-primary ring-1 ring-inset ring-primary/15",
        size === "sm" && "size-7 text-[11px]",
        size === "md" && "size-8.5 text-[12px]",
        size === "lg" && "size-10 text-[13px]",
        className,
      )}
      title={name}
    >
      {initials(name) || "?"}
    </span>
  );
}

export function Money({
  value,
  currency = "GHS",
  className,
  signDisplay = "auto",
  colored = false,
}: {
  value: string | number | null | undefined;
  currency?: string;
  className?: string;
  signDisplay?: "auto" | "never" | "always";
  colored?: boolean;
}) {
  const amount = Number.parseFloat(String(value ?? "0")) || 0;
  const tone =
    colored && amount !== 0
      ? amount < 0
        ? "text-danger"
        : "text-success"
      : undefined;
  return (
    <span className={cn("money whitespace-nowrap", tone, className)}>
      {formatMoney(value, currency, { signDisplay })}
    </span>
  );
}

/** Splits the symbol from the number so cards can scale them differently. */
export function MoneyDisplay({
  value,
  currency = "GHS",
  className,
  symbolClassName,
  amountClassName,
}: {
  value: string | number | null | undefined;
  currency?: string;
  className?: string;
  symbolClassName?: string;
  amountClassName?: string;
}) {
  const parts = formatMoneyParts(value, currency);
  return (
    <span className={cn("money inline-flex items-baseline gap-1", className)}>
      <span className={cn("text-muted", symbolClassName)}>{parts.symbol}</span>
      <span className={cn("font-serif", parts.negative && "text-danger", amountClassName)}>
        {parts.negative ? "−" : ""}
        {parts.amount}
      </span>
    </span>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-8.5 pr-3 text-sm text-foreground placeholder:text-faint transition-colors focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
      />
    </div>
  );
}

export interface TabItem {
  value: string;
  label: ReactNode;
  count?: number;
}

export function Tabs({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-1 overflow-x-auto", className)} role="tablist">
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "bg-surface text-foreground shadow-[0_1px_2px_rgba(13,21,38,0.08)] ring-1 ring-line"
                : "text-muted hover:bg-surface-2 hover:text-foreground",
            )}
          >
            {item.label}
            {item.count !== undefined ? (
              <span className={cn("text-[11px] tabular-nums", active ? "text-faint" : "text-faint/80")}>
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

// ── Dropdown menu ────────────────────────────────────────────────────────────

const MenuContext = createContext<{ close: () => void } | null>(null);

export function Menu({
  trigger,
  children,
  align = "right",
  className,
  panelClassName,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      <div onClick={() => setOpen((value) => !value)} className="contents">
        {trigger}
      </div>
      {open ? (
        <MenuContext.Provider value={{ close: () => setOpen(false) }}>
          <div
            className={cn(
              "animate-pop absolute z-50 mt-1.5 min-w-52 overflow-hidden rounded-[4px] border border-line bg-elevated p-1 shadow-pop",
              align === "right" ? "right-0" : "left-0",
              panelClassName,
            )}
          >
            {children}
          </div>
        </MenuContext.Provider>
      ) : null}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  disabled,
  className,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const menu = useContext(MenuContext);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onClick?.();
        menu?.close();
      }}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:pointer-events-none disabled:opacity-50",
        danger
          ? "text-danger hover:bg-danger-soft"
          : "text-foreground hover:bg-surface-2",
        className,
      )}
    >
      {icon ? <span className="text-muted">{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
      {children}
    </p>
  );
}

export function MenuSeparator() {
  return <div className="mx-1 my-1 h-px bg-line" />;
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("font-mono text-[12px] tracking-tight text-muted", className)}>
      {children}
    </span>
  );
}
