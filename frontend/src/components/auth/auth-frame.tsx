"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Lock, ShieldCheck, Sparkles } from "lucide-react";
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
    <div className="app-canvas grid min-h-screen lg:grid-cols-[1.02fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#0b1511] text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(720px 420px at 88% 4%, rgba(79,209,165,0.16), transparent 70%), radial-gradient(600px 380px at -10% 92%, rgba(224,180,92,0.12), transparent 70%)",
          }}
        />
        <div className="relative px-10 pt-9 xl:px-14">
          <Brand inverted />
        </div>

        <div className="relative px-10 xl:px-14">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11.5px] text-white/70">
            <Sparkles className="size-3 text-[#4fd1a5]" />
            Built for multi-company finance teams
          </p>
          <h1 className="max-w-[17ch] text-[42px] font-semibold leading-[1.04] tracking-[-0.035em] xl:text-[48px]">
            A quieter way to close the books.
          </h1>
          <p className="mt-4 max-w-[40ch] text-[14.5px] leading-6 text-white/55">
            LedgerFlow keeps cash, customers, suppliers and the general ledger in
            one precise place — so month-end feels less like archaeology.
          </p>

          <ul className="mt-8 space-y-3">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-[13.5px] text-white/70">
                <span className="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-[#4fd1a5]/15 text-[#4fd1a5]">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {point}
              </li>
            ))}
          </ul>

          <div className="mt-10 max-w-md rounded-[18px] border border-white/10 bg-white/[0.04] p-5 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)] backdrop-blur">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.09em] text-white/40">
              <span>Trial balance</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#4fd1a5]/12 px-2 py-0.5 text-[10px] tracking-normal text-[#7fe3c0]">
                <span className="size-1.5 rounded-full bg-[#4fd1a5]" />
                Balanced
              </span>
            </div>
            <div className="mt-4 space-y-2.5 text-[13px]">
              {[
                ["Cash and bank", "₵ 84,250.00"],
                ["Accounts receivable", "₵ 26,480.00"],
                ["Accounts payable", "₵ 12,940.00"],
                ["Revenue (year to date)", "₵ 218,700.00"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4">
                  <span className="text-white/55">{label}</span>
                  <span className="font-mono text-[12.5px] tabular-nums text-white/85">{value}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-white/40">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3" />
                Period locked · Nov 2026
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-3" />
                Audit trail on
              </span>
            </div>
          </div>
        </div>

        <div className="relative px-10 pb-9 pt-8 text-[11.5px] text-white/35 xl:px-14">
          © {year ?? 2026} LedgerFlow. Double-entry, without the double work.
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
