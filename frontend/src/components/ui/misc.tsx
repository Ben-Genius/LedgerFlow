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
          <p className="mb-1.5 text-[13px] font-medium text-muted">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-[30px] font-medium leading-[1.08] tracking-[-0.035em] sm:text-[40px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-[14.5px] leading-6 text-muted">{description}</p>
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
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
          {icon}
        </div>
      ) : null}
      <h3 className="text-[16px] font-medium tracking-[-0.01em]">{title}</h3>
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
  return <div className={cn("skeleton rounded-md", className)} />;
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
        size === "sm" && "size-8 text-[11px]",
        size === "md" && "size-10 text-[12.5px]",
        size === "lg" && "size-12 text-[14px]",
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
      <span className={cn("font-display tracking-[-0.035em]", parts.negative && "text-danger", amountClassName)}>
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
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-md border border-line bg-surface pl-10 pr-4 text-sm text-foreground placeholder:text-faint transition-colors focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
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
    <div className={cn("flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-md border border-[color:var(--card-border)] bg-surface p-1 shadow-[var(--shadow-card)]", className)} role="tablist">
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative flex h-8.5 shrink-0 items-center gap-1.5 rounded-md px-4 text-[13px] font-medium transition-colors",
              active
                ? "bg-foreground text-background"
                : "text-muted hover:bg-surface-2 hover:text-foreground",
            )}
          >
            {item.label}
            {item.count !== undefined ? (
              <span className={cn("text-[11px] tabular-nums", active ? "opacity-60" : "text-faint")}>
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
              "animate-pop absolute z-50 mt-2 min-w-52 overflow-hidden rounded-md border border-line bg-elevated p-1.5 shadow-pop",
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
        "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13px] transition-colors disabled:pointer-events-none disabled:opacity-50",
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
    <p className="px-3 pb-1 pt-2 text-[12px] font-medium text-faint">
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
