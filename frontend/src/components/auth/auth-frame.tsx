"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { Brand } from "@/components/shell/app-shell";

const POINTS = [
  "One ledger across every company you run",
  "Post, reverse and lock periods with a full audit trail",
  "Reports that reconcile — trial balance, general ledger, P&L",
];

export function AuthFrame({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => setYear(new Date().getFullYear()), []);

  return (
    <div className="grid min-h-screen bg-background p-0 lg:grid-cols-[1fr_1fr] lg:gap-3 lg:p-3">
      <aside className="relative hidden overflow-hidden rounded-md bg-ink text-ink-foreground lg:flex lg:flex-col lg:justify-between">
        {/* Two soft violet arcs, echoing the gauge on the dashboard */}
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full border-[56px] border-primary/25" />
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-[300px] rounded-full border border-white/10" />
        <div className="relative px-10 pt-9 xl:px-14">
          <Brand inverted />
        </div>

        <div className="relative px-10 xl:px-14">
          <p className="inline-flex rounded-md border border-white/15 px-3 py-1 text-[12.5px] text-ink-muted">
            Accounting for Ghanaian businesses
          </p>
          <h1 className="mt-5 max-w-[16ch] font-display text-[44px] font-medium leading-[1.04] tracking-[-0.04em] xl:text-[54px]">
            Books that balance, every time.
          </h1>
          <p className="mt-4 max-w-[42ch] text-[15px] leading-6 text-ink-muted">
            Cash, customers, suppliers and the general ledger in one double-entry record,
            with every posting traceable to who made it.
          </p>

          <ul className="mt-7 space-y-2.5">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-[14px] text-ink-foreground/85">
                <span className="mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-full bg-primary"><Check className="size-3 text-white" strokeWidth={3} /></span>
                {point}
              </li>
            ))}
          </ul>

          {/* A page from the ledger: ruled lines, a double rule under the total. */}
          <figure className="mt-10 max-w-md rounded-md bg-white p-6 text-[#101114] shadow-pop">
            <figcaption className="flex items-baseline justify-between border-b-2 border-[#101114] pb-2.5">
              <span className="font-display text-[17px] font-medium tracking-[-0.02em]">Trial balance</span>
              <span className="rounded-md bg-[#efebff] px-2.5 py-0.5 text-[11.5px] font-medium text-[#6e47ff]">30 Nov 2026</span>
            </figcaption>
            <table className="mt-1 w-full text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[#5b606b]">
                  <th className="py-2 text-left font-medium">Account</th>
                  <th className="py-2 text-right font-medium">Debit</th>
                  <th className="py-2 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody className="money">
                {[
                  ["Cash and bank", "84,250.00", ""],
                  ["Accounts receivable", "26,480.00", ""],
                  ["Accounts payable", "", "12,940.00"],
                  ["Revenue", "", "97,790.00"],
                ].map(([label, debit, credit]) => (
                  <tr key={label} className="border-t border-[#e8eaee]">
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right">{debit}</td>
                    <td className="py-1.5 text-right">{credit}</td>
                  </tr>
                ))}
                <tr className="border-t border-[#101114] font-semibold">
                  <td className="pt-1.5">Total</td>
                  <td className="border-b-[3px] border-double border-[#101114] pt-1.5 text-right">110,730.00</td>
                  <td className="border-b-[3px] border-double border-[#101114] pt-1.5 text-right">110,730.00</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-4 flex items-center gap-1.5 text-[11.5px] text-[#5b606b]">
              <Lock className="size-3" />
              Period locked · audit trail on
            </p>
          </figure>
        </div>

        <div className="relative px-10 pb-9 pt-8 text-[12px] text-ink-muted xl:px-14">
          © {year ?? 2026} LedgerFlow. Double-entry bookkeeping.
        </div>
      </aside>

      <main className="flex min-h-screen flex-col rounded-md bg-surface lg:min-h-0">
        <div className="flex items-center justify-between px-5 pt-5 lg:hidden">
          <Brand />
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="animate-rise w-full max-w-[420px]">
            {children}
            {footer ? <div className="mt-8">{footer}</div> : null}
          </div>
        </div>
        <footer className="px-5 pb-6 text-center text-[11px] text-faint lg:text-left lg:px-8">
          Your data is isolated per organisation and protected by row-level security.
        </footer>
      </main>
    </div>
  );
}
