"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { controlClass, Field } from "./input";

export interface SearchSelectOption {
  value: string;
  label: string;
  /** Secondary text matched by search too, e.g. an account code or email. */
  hint?: string;
  /** Options sharing a group are listed under one heading. */
  group?: string;
  disabled?: boolean;
}

/**
 * A dropdown for lists that grow (accounts, contacts, projects). Past `searchAfter`
 * options it adds a search field; arrow keys, Enter and Escape work as in a native select.
 * The panel is portalled with fixed positioning so modals and scroll areas cannot clip it.
 */
export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = "Choose…",
  searchPlaceholder = "Search",
  label,
  hint,
  error,
  required,
  id,
  disabled,
  size = "md",
  className,
  fieldClassName,
  searchAfter = 7,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  id?: string;
  disabled?: boolean;
  /** sm fits dense rows such as journal lines. */
  size?: "sm" | "md";
  className?: string;
  fieldClassName?: string;
  searchAfter?: number;
  "aria-label"?: string;
}) {
  const generated = useId();
  const triggerId = id ?? generated;
  const listId = `${triggerId}-list`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null);

  const searchable = options.length > searchAfter;
  const selected = options.find((option) => option.value === value) ?? null;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) => option.label.toLowerCase().includes(needle) || option.hint?.toLowerCase().includes(needle),
    );
  }, [options, query]);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const box = trigger.getBoundingClientRect();
    const gap = 6;
    const below = window.innerHeight - box.bottom - gap - 8;
    const above = box.top - gap - 8;
    const openUp = below < 240 && above > below;
    const width = Math.max(box.width, 240);
    const left = Math.min(box.left, window.innerWidth - width - 8);
    setRect(
      openUp
        ? { left, width, bottom: window.innerHeight - box.top + gap, maxHeight: Math.min(above, 360) }
        : { left, width, top: box.bottom + gap, maxHeight: Math.min(below, 360) },
    );
  }, []);

  function show() {
    if (disabled) return;
    setQuery("");
    const index = options.findIndex((option) => option.value === value);
    setActive(Math.max(index, 0));
    place();
    setOpen(true);
  }

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  function choose(option: SearchSelectOption | undefined) {
    if (!option || option.disabled) return;
    onChange(option.value);
    close();
  }

  // Focus the search (or the list) once the panel is open.
  useLayoutEffect(() => {
    if (!open) return;
    (searchable ? searchRef.current : listRef.current)?.focus();
  }, [open, searchable]);

  // Keep the panel attached while the page or a modal scrolls; close on outside clicks.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) close(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, place, close]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function move(step: number) {
    if (filtered.length === 0) return;
    let next = active;
    for (let tries = 0; tries < filtered.length; tries += 1) {
      next = (next + step + filtered.length) % filtered.length;
      if (!filtered[next].disabled) break;
    }
    setActive(next);
  }

  function onPanelKey(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(filtered[active]);
    } else if (event.key === "Escape") {
      // Stop here so an enclosing modal does not close too.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close(false);
    }
  }

  function onTriggerKey(event: KeyboardEvent) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      show();
    }
  }

  const activeId = filtered[active] ? `${listId}-${active}` : undefined;

  const trigger = (
    <button
      ref={triggerRef}
      id={triggerId}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-label={ariaLabel}
      aria-invalid={Boolean(error) || undefined}
      disabled={disabled}
      onClick={() => (open ? close() : show())}
      onKeyDown={onTriggerKey}
      className={cn(
        size === "sm"
          ? "h-8.5 w-full rounded-lg border border-line bg-surface px-2 text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          : controlClass,
        "flex items-center gap-2 text-left",
        size === "md" && "pl-3.5 pr-3",
        error && "border-danger",
        className,
      )}
    >
      <span className={cn("min-w-0 flex-1 truncate", !selected && "text-faint")}>
        {selected ? selected.label : placeholder}
      </span>
      <ChevronDown className={cn("size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} />
    </button>
  );

  const panel =
    open && rect
      ? createPortal(
          <div
            ref={panelRef}
            onKeyDown={onPanelKey}
            className="animate-pop fixed z-[90] flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-elevated shadow-pop"
            style={{ left: rect.left, width: rect.width, top: rect.top, bottom: rect.bottom, maxHeight: rect.maxHeight }}
          >
            {searchable ? (
              <div className="relative border-b border-line p-1.5">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  placeholder={searchPlaceholder}
                  role="searchbox"
                  aria-controls={listId}
                  aria-activedescendant={activeId}
                  className="h-9 w-full rounded-lg bg-surface-2 pl-8 pr-3 text-[13px] text-foreground placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ) : null}
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-activedescendant={searchable ? undefined : activeId}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none"
            >
              {filtered.map((option, index) => {
                const heading = option.group && option.group !== filtered[index - 1]?.group ? option.group : null;
                const isSelected = option.value === value;
                return [
                  heading ? (
                    <li
                      key={`g-${heading}`}
                      role="presentation"
                      className="px-2.5 pb-1 pt-2.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint"
                    >
                      {heading}
                    </li>
                  ) : null,
                  <li
                    key={option.value || "__empty"}
                    id={`${listId}-${index}`}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onPointerMove={() => !option.disabled && setActive(index)}
                    onClick={() => choose(option)}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px]",
                      index === active && "bg-surface-2",
                      option.disabled && "cursor-not-allowed text-faint",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{option.label}</span>
                      {option.hint ? <span className="block truncate text-[11.5px] text-faint">{option.hint}</span> : null}
                    </span>
                    {isSelected ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
                  </li>,
                ];
              })}
              {filtered.length === 0 ? (
                <li className="px-2.5 py-6 text-center text-[12.5px] text-muted">Nothing matches “{query}”</li>
              ) : null}
            </ul>
          </div>,
          document.body,
        )
      : null;

  if (label || hint || error) {
    return (
      <Field label={label} hint={hint} error={error} required={required} htmlFor={triggerId} className={fieldClassName}>
        {trigger}
        {panel}
      </Field>
    );
  }
  return (
    <>
      {trigger}
      {panel}
    </>
  );
}
