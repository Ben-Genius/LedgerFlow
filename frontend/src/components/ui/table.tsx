import type { ReactNode, TableHTMLAttributes, ThHTMLAttributes, TdHTMLAttributes, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Horizontal scroll on narrow screens. With `scroll`, long tables also scroll inside
 * a fixed height so a sticky header and totals row stay in view.
 */
export function TableWrap({ className, scroll = false, children }: { className?: string; scroll?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "w-full overflow-x-auto",
        scroll && "max-h-[min(72vh,760px)] overflow-y-auto overscroll-contain",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Table({ className, children, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <table className={cn("w-full border-collapse text-left text-sm", className)} {...props}>
      {children}
    </table>
  );
}

export function THead({ children, sticky = false }: { children: ReactNode; sticky?: boolean }) {
  return (
    <thead
      className={cn(
        sticky ? "sticky top-0 z-10 bg-surface-2 shadow-[inset_0_-1px_0_var(--line)]" : "bg-surface-2/80",
      )}
    >
      {children}
    </thead>
  );
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

export function Th({
  className,
  numeric,
  children,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-5 py-3 text-[12.5px] font-medium text-muted",
        numeric && "text-right",
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function Tr({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        "border-b border-line transition-colors last:border-0 hover:bg-surface-2/70",
        className,
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

export function Td({
  className,
  numeric,
  children,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn(
        "px-5 py-3 align-middle",
        numeric && "text-right money",
        className,
      )}
      {...props}
    >
      {children}
    </td>
  );
}

export function TableEmpty({
  colSpan,
  children,
}: {
  colSpan: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-5 py-12 text-center text-sm text-muted">
        {children}
      </td>
    </tr>
  );
}

/** Footer pager for a table: "1–25 of 80" with Previous / Next. Buttons hide when everything fits on one page. */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  noun = "results",
  bordered = true,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  noun?: string;
  /** Top border and card padding, for sitting at the foot of a Card. */
  bordered?: boolean;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted",
        bordered && "border-t border-line px-5 py-3",
        className,
      )}
    >
      <span>{total === 0 ? `No ${noun}` : `${(current - 1) * pageSize + 1}–${Math.min(current * pageSize, total)} of ${total}`}</span>
      {pages > 1 ? (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" disabled={current <= 1} onClick={() => onPageChange(current - 1)}>Previous</Button>
          <span className="px-2 text-faint">Page {current} of {pages}</span>
          <Button size="sm" variant="secondary" disabled={current >= pages} onClick={() => onPageChange(current + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  );
}
