"use client";

import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const CONTROL =
  "w-full rounded-[var(--radius-field)] border border-line-strong bg-surface text-foreground placeholder:text-faint transition-[border-color,box-shadow] duration-150 hover:border-faint/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 disabled:bg-surface-2 disabled:text-muted";

/** The text-input look, for inputs that need custom markup inside a <Field>. */
export const controlClass = `${CONTROL} h-10.5 text-sm`;
export const inputClass = `${controlClass} px-3`;

export interface FieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ label, hint, error, required, htmlFor, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label ? (
        <label htmlFor={htmlFor} className="flex items-center gap-1 text-[13px] font-medium text-foreground">
          {label}
          {required ? <span className="text-danger">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="text-[12px] leading-4 text-danger">{error}</p>
      ) : hint ? (
        <p className="text-[12px] leading-4 text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  fieldClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, label, hint, error, fieldClassName, required, id, ...props },
  ref,
) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={fieldClassName}>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        className={cn(CONTROL, "h-10.5 px-3.5 text-sm", error && "border-danger focus:border-danger focus:ring-danger/15", className)}
        {...props}
      />
    </Field>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  fieldClassName?: string;
}>(function Textarea(
  { className, label, hint, error, required, id, fieldClassName, ...props },
  ref,
) {
  const generated = useId();
  const inputId = id ?? generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={fieldClassName}>
      <textarea
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        className={cn(CONTROL, "min-h-20 px-3.5 py-2.5 text-sm leading-5", error && "border-danger focus:border-danger focus:ring-danger/15", className)}
        {...props}
      />
    </Field>
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  fieldClassName?: string;
  htmlFor?: string;
}>(function Select(
  { className, label, hint, error, required, id, htmlFor, fieldClassName, children, ...props },
  ref,
) {
  const generated = useId();
  const inputId = id ?? htmlFor ?? generated;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={fieldClassName}>
      <div className="relative">
        <select
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          className={cn(
            CONTROL,
            "h-10.5 appearance-none py-0 pl-3.5 pr-9 text-sm",
            error && "border-danger focus:border-danger focus:ring-danger/15",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
      </div>
    </Field>
  );
});

export function Checkbox({
  label,
  hint,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={props.id ?? id} className={cn("flex cursor-pointer items-start gap-2.5", className)}>
      <input
        id={props.id ?? id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 rounded-md border border-line-strong accent-[var(--primary)]"
        {...props}
      />
      <span className="text-sm leading-5">
        {label}
        {hint ? <span className="mt-0.5 block text-[12px] leading-4 text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={cn("flex items-center gap-3", disabled ? "opacity-60" : "cursor-pointer")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-5.5 w-9.5 shrink-0 rounded-full border transition-colors duration-200",
          checked ? "border-primary bg-primary" : "border-line-strong bg-surface-2",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left] duration-200",
            checked ? "left-[18px]" : "left-0.5",
          )}
        />
      </button>
      {label ? <span className="text-sm">{label}</span> : null}
    </label>
  );
}
