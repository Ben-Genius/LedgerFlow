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
    <div className="grid min-h-screen bg-surface lg:grid-cols-[1fr_1fr]">
      <aside className="hidden bg-chrome text-chrome-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="px-10 pt-9 xl:px-14">
          <Brand inverted />
        </div>

        <div className="px-10 xl:px-14">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-chrome-muted">
            Accounting for Ghanaian businesses
          </p>
          <h1 className="mt-3 max-w-[18ch] font-serif text-[40px] font-semibold leading-[1.1] xl:text-[46px]">
            Books that balance, every time.
          </h1>
          <p className="mt-4 max-w-[42ch] text-[14.5px] leading-6 text-chrome-muted">
            Cash, customers, suppliers and the general ledger in one double-entry record,
            with every posting traceable to who made it.
          </p>

          <ul className="mt-7 space-y-2.5">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-[13.5px] text-chrome-foreground/85">
                <Check className="mt-0.5 size-4 shrink-0 text-chrome-muted" strokeWidth={2.5} />
                {point}
              </li>
            ))}
          </ul>

          {/* A page from the ledger: ruled lines, a double rule under the total. */}
          <figure className="mt-10 max-w-md rounded-[2px] bg-[#fbfaf6] p-5 text-[#14213d]">
            <figcaption className="flex items-baseline justify-between border-b-2 border-[#14213d] pb-2">
              <span className="font-serif text-[15px] font-semibold">Trial balance</span>
              <span className="text-[11px] uppercase tracking-[0.08em] text-[#4a5570]">30 Nov 2026</span>
            </figcaption>
            <table className="mt-1 w-full text-[13px]">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.08em] text-[#4a5570]">
                  <th className="py-1.5 text-left font-semibold">Account</th>
                  <th className="py-1.5 text-right font-semibold">Debit</th>
                  <th className="py-1.5 text-right font-semibold">Credit</th>
                </tr>
              </thead>
              <tbody className="money">
                {[
                  ["Cash and bank", "84,250.00", ""],
                  ["Accounts receivable", "26,480.00", ""],
                  ["Accounts payable", "", "12,940.00"],
                  ["Revenue", "", "97,790.00"],
                ].map(([label, debit, credit]) => (
                  <tr key={label} className="border-t border-[#dfe3ea]">
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right">{debit}</td>
                    <td className="py-1.5 text-right">{credit}</td>
                  </tr>
                ))}
                <tr className="border-t border-[#14213d] font-semibold">
                  <td className="pt-1.5">Total</td>
                  <td className="border-b-[3px] border-double border-[#14213d] pt-1.5 text-right">110,730.00</td>
                  <td className="border-b-[3px] border-double border-[#14213d] pt-1.5 text-right">110,730.00</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#4a5570]">
              <Lock className="size-3" />
              Period locked · audit trail on
            </p>
          </figure>
        </div>

        <div className="px-10 pb-9 pt-8 text-[11.5px] text-chrome-muted xl:px-14">
          © {year ?? 2026} LedgerFlow. Double-entry bookkeeping.
        </div>
      </aside>

      <main className="flex min-h-screen flex-col">
        <div className="flex items-center justify-between px-5 pt-5 lg:hidden">
          <Brand />
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="animate-rise w-full max-w-[400px]">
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
