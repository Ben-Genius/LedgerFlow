"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle" | "inverse";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<ButtonVariant, string> = {
  /** Ink pill: the one main action on a screen. Flips to light ink in dark mode. */
  primary: "bg-foreground text-background hover:bg-foreground/85",
  secondary:
    "border border-line bg-surface text-foreground shadow-[var(--shadow-card)] hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-foreground",
  danger: "bg-danger text-white hover:bg-danger/90",
  subtle: "bg-primary-soft text-primary hover:bg-primary-soft/70",
  /** Violet pill, for a highlight action such as Create. */
  inverse: "bg-primary text-primary-foreground hover:bg-primary-hover",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8.5 gap-1.5 rounded-[var(--radius-control)] px-3.5 text-[13px]",
  md: "h-10 gap-2 rounded-[var(--radius-control)] px-4.5 text-sm",
  lg: "h-12 gap-2 rounded-[var(--radius-control)] px-6 text-[15px]",
  icon: "size-10 rounded-full",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { className, variant = "secondary", size = "md", loading, disabled, children, ...props },
    ref,
  ) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
          VARIANTS[variant],
          SIZES[size],
          className,
        )}
        {...props}
      >
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        {children}
      </button>
    );
  },
);
