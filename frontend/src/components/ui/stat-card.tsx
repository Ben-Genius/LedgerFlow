import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export type Tone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger" | "info";

const DISC: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  primary: "bg-primary-soft text-primary",
  accent: "bg-accent-soft text-accent",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

const TEXT: Record<Tone, string> = {
  neutral: "text-muted",
  primary: "text-primary",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
};

/** Round icon badge used in stat cards, list rows and empty states. */
export function IconDisc({
  tone = "neutral",
  size = "md",
  className,
  children,
}: {
  tone?: Tone;
  size?: "sm" | "md" | "lg";
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full [&_svg]:size-4",
        size === "sm" ? "size-8" : size === "lg" ? "size-11" : "size-9",
        DISC[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Change against a previous period. Green when the move is good for the business. */
export function DeltaChip({ change, goodWhenUp = true }: { change: number; goodWhenUp?: boolean }) {
  const up = change >= 0;
  const good = up === goodWhenUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[12px] font-medium",
        good ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
      )}
    >
      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
      {Math.abs(change).toFixed(1)}%
    </span>
  );
}

/** Splits "GH₵1,234.50" into a small currency mark and the figure, as in "GHS 11.7M". */
function splitCurrency(value: ReactNode): { unit: string | null; figure: ReactNode } {
  if (typeof value !== "string") return { unit: null, figure: value };
  const match = /^(-?)([^\d\s.,-]+)\s?(.+)$/.exec(value);
  if (!match) return { unit: null, figure: value };
  return { unit: match[2], figure: `${match[1]}${match[3]}` };
}

/** Uppercase, letter-spaced label used on every analytics frame. */
export function FrameLabel({ children, info, icon }: { children: ReactNode; info?: string; icon?: ReactNode }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted [&_svg]:size-3.5">
      {icon}
      <span className="truncate">{children}</span>
      {info ? (
        <span title={info} aria-label={info} className="shrink-0 text-faint">
          <Info className="!size-3" />
        </span>
      ) : null}
    </p>
  );
}

/**
 * Tiny vertical bars for a real series (oldest → newest). The latest bar is solid.
 * Draw nothing rather than a fake trend: callers pass only data they have.
 */
export function MiniBars({ values, tone = "primary", label }: { values: number[]; tone?: "primary" | "accent"; label?: string }) {
  const max = Math.max(...values.map(Math.abs), 0);
  if (values.length < 2 || max === 0) return null;
  return (
    <div className="flex h-8 shrink-0 items-end gap-[3px]" role="img" aria-label={label}>
      {values.map((value, index) => (
        <span
          key={index}
          className={cn(
            "w-1 rounded-[2px]",
            tone === "accent" ? "bg-accent" : "bg-primary",
            index === values.length - 1 ? "opacity-100" : "opacity-25",
          )}
          style={{ height: `${Math.max((Math.abs(value) / max) * 100, 8)}%` }}
        />
      ))}
    </div>
  );
}

/**
 * Headline-number card in a two-layer frame: a tinted outer frame with a footer line,
 * holding a white card with the label, the figure (small currency mark) and an optional trend.
 */
export function StatCard({
  label,
  value,
  icon,
  tone = "neutral",
  valueTone,
  hint,
  info,
  change = null,
  changeLabel = "vs last month",
  goodWhenUp = true,
  trend,
  trendTone,
  title,
  className,
  children,
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  /** Colour for the figure itself, for signed results such as profit or a difference. */
  valueTone?: "success" | "danger" | "warning" | "primary";
  /** Footer text on the left: what the number counts. */
  hint?: ReactNode;
  /** Longer explanation shown on the info icon. */
  info?: string;
  change?: number | null;
  changeLabel?: string;
  goodWhenUp?: boolean;
  /** A real series, oldest first, drawn as mini bars beside the figure. */
  trend?: number[];
  trendTone?: "primary" | "accent";
  /** Exact value for the tooltip when the figure is rounded. */
  title?: string;
  className?: string;
  children?: ReactNode;
}) {
  const { unit, figure } = splitCurrency(value);
  const up = (change ?? 0) >= 0;
  const good = up === goodWhenUp;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-[var(--radius-frame)] border border-line bg-surface-2 p-1",
        className,
      )}
    >
      <div className="flex flex-1 flex-col rounded-[var(--radius-card)] border border-line bg-surface px-4 py-4 shadow-[var(--shadow-card)]">
        <FrameLabel info={info} icon={icon ? <span className={cn("grid place-items-center", TEXT[tone])}>{icon}</span> : undefined}>
          {label}
        </FrameLabel>
        <div className="mt-4 flex items-end justify-between gap-3">
          <p
            title={title}
            className={cn(
              "money min-w-0 whitespace-nowrap font-mono text-[clamp(18px,1.5vw,22px)] font-medium leading-none tracking-[-0.04em]",
              valueTone === "success" && "text-success",
              valueTone === "danger" && "text-danger",
              valueTone === "warning" && "text-warning",
              valueTone === "primary" && "text-primary",
            )}
          >
            {unit ? <span className="mr-1 align-[3px] text-[12px] font-medium tracking-normal text-faint">{unit}</span> : null}
            {figure}
          </p>
          {trend ? <MiniBars values={trend} tone={trendTone ?? (tone === "accent" ? "accent" : "primary")} label={`${label} trend`} /> : null}
        </div>
        {children ? <div className="mt-auto pt-4">{children}</div> : null}
      </div>
      {/* Footer always takes its line so cards in a row share the same edges. */}
      <div className="flex min-h-8 items-center justify-between gap-3 px-3 pb-1 pt-1.5 text-[12px] text-muted">
          <span className="min-w-0 truncate">{hint}</span>
          {change !== null ? (
            <span className="flex shrink-0 items-center gap-1">
              <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-success" : "text-danger")}>
                {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                {Math.abs(change).toFixed(1)}%
              </span>
              <span className="text-faint">{changeLabel}</span>
            </span>
          ) : null}
      </div>
    </div>
  );
}

/**
 * Analytics panel in the same frame: a label row (with optional info and action) on the tint,
 * and the content in a white inner card. Use for charts, gauges, ranked lists.
 */
export function Panel({
  title,
  info,
  action,
  footer,
  className,
  bodyClassName,
  children,
}: {
  title: ReactNode;
  info?: string;
  action?: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn("flex min-w-0 flex-col rounded-[var(--radius-frame)] border border-line bg-surface-2 p-1", className)}
    >
      <header className="flex min-h-10 items-center justify-between gap-3 px-3 py-1.5">
        <FrameLabel info={info}>{title}</FrameLabel>
        {action ? <div className="flex shrink-0 items-center gap-2 text-[12.5px]">{action}</div> : null}
      </header>
      <div
        className={cn(
          "min-w-0 flex-1 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]",
          bodyClassName ?? "p-4",
        )}
      >
        {children}
      </div>
      {footer ? <div className="flex items-center justify-between gap-3 px-3 pb-1 pt-1.5 text-[12px] text-muted">{footer}</div> : null}
    </section>
  );
}

/** One legend line under a gauge or split bar: dot, label, value, share. */
export function LegendRow({
  color,
  label,
  value,
  share,
}: {
  color: string;
  label: ReactNode;
  value: ReactNode;
  share?: number | null;
}) {
  return (
    <div className="flex items-center gap-2.5 py-1.5 text-[13px]">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-1 truncate text-muted">{label}</span>
      <span className="money font-mono font-medium">{value}</span>
      {share !== undefined && share !== null ? (
        <span className="w-10 text-right font-mono text-[12px] text-faint">{Math.round(share)}%</span>
      ) : null}
    </div>
  );
}

/** A thin progress bar. Turns warning past 90% and danger past 100%. */
export function Meter({
  value,
  className,
  label,
  tone,
  onDark = false,
}: {
  /** Percentage; may exceed 100. */
  value: number;
  className?: string;
  label?: string;
  /** Fixed colour. Without it the bar reads as a budget: warning past 90%, danger past 100%. */
  tone?: "primary" | "danger";
  /** Lighter track for use on ink or coloured panels. */
  onDark?: boolean;
}) {
  const clamped = Math.max(0, Math.min(value, 100));
  const fill =
    tone === "danger" ? "bg-danger" : tone === "primary" ? "bg-primary" : value > 100 ? "bg-danger" : value > 90 ? "bg-warning" : "bg-primary";
  return (
    <div
      className={cn("h-2 w-full overflow-hidden rounded-lg", onDark ? "bg-white/15" : "bg-surface-2", className)}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className={cn("h-full rounded-lg transition-[width] duration-500", fill)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Pager-free toolbar row above a list: filters on the left, extra controls on the right. */
export function Toolbar({ children, end, className }: { children: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2 px-5 py-4", className)}>
      {children}
      {end ? <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div> : null}
    </div>
  );
}
