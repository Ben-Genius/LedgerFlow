"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi } from "@/lib/hooks/use-api";
import type { Contact, FinancialAccount, InvoiceSummary, Paged, Transaction } from "@/lib/api/types";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Step {
  key: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

const dismissKey = (entityId: string) => `lf:getting-started-dismissed:${entityId}`;
const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
};

/** First steps for a new company. Each step opens the form that completes it. */
export function GettingStarted() {
  const router = useRouter();
  const { entity, can } = useOrg();
  const entityId = entity?.id ?? null;
  const base = entityId ? `/legal-entities/${entityId}` : null;

  const storedDismissed = useSyncExternalStore(
    subscribe,
    () => (entityId ? window.localStorage.getItem(dismissKey(entityId)) === "1" : false),
    () => true,
  );
  const [dismissedNow, setDismissedNow] = useState(false);

  const accounts = useApi<FinancialAccount[]>(base && can("accounts.view") ? `${base}/financial-accounts` : null);
  const customers = useApi<Contact[]>(base && can("receivables.view") ? `${base}/contacts?role=customer` : null);
  const invoices = useApi<Paged<InvoiceSummary>>(base && can("receivables.view") ? `${base}/invoices?pageSize=1` : null);
  const transactions = useApi<Paged<Transaction>>(base && can("transactions.view") ? `${base}/transactions?pageSize=1` : null);

  if (!entityId || storedDismissed || dismissedNow) return null;
  if (!accounts.data || !customers.data || !invoices.data || !transactions.data) return null;

  const steps: Step[] = [
    {
      key: "account",
      title: "Add where your money is",
      description: "A bank account, MoMo wallet or cash box, with its opening balance.",
      href: "/accounts?new=1",
      done: accounts.data.length > 0,
    },
    {
      key: "customer",
      title: "Add a customer",
      description: "Who you sell to, so invoices and receivables are tracked by name.",
      href: "/sales/customers?new=1",
      done: customers.data.length > 0,
    },
    {
      key: "invoice",
      title: "Create your first invoice",
      description: "Issue it to post revenue and see what customers owe you.",
      href: "/sales/invoices?new=1",
      done: invoices.data.total > 0,
    },
    {
      key: "transaction",
      title: "Record money in or out",
      description: "Expenses, receipts and transfers between your accounts.",
      href: "/transactions?new=1",
      done: transactions.data.total > 0,
    },
  ];
  const completed = steps.filter((step) => step.done).length;
  if (completed === steps.length) return null;
  const next = steps.find((step) => !step.done);

  function dismiss() {
    if (entityId) window.localStorage.setItem(dismissKey(entityId), "1");
    setDismissedNow(true);
  }

  return (
    <Card className="relative overflow-hidden">
      <div className="relative p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-primary">Get started</p>
            <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.01em]">Set up {entity?.name} in four steps</h2>
            <p className="mt-1 text-[12.5px] text-muted">
              {completed} of {steps.length} done. Every figure on this dashboard comes from these records.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Hide getting started"
            className="rounded-[4px] p-1.5 text-faint transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={completed}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(completed / steps.length) * 100}%` }} />
        </div>
        <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {steps.map((step, index) => {
            const isNext = step === next;
            return (
              <li key={step.key}>
                <button
                  type="button"
                  disabled={step.done}
                  onClick={() => router.push(step.href)}
                  className={cn(
                    "group flex h-full w-full flex-col gap-1.5 rounded-[4px] border p-3.5 text-left transition-colors",
                    step.done
                      ? "cursor-default border-line bg-surface-2/50"
                      : isNext
                        ? "border-primary/40 bg-primary-soft/40 hover:border-primary"
                        : "border-line hover:border-line-strong hover:bg-surface-2/60",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                        step.done ? "bg-primary text-primary-foreground" : isNext ? "bg-primary/15 text-primary" : "bg-surface-2 text-muted",
                      )}
                    >
                      {step.done ? <Check className="size-3" /> : index + 1}
                    </span>
                    <span className={cn("text-[13px] font-medium", step.done && "text-muted line-through decoration-line-strong")}>
                      {step.title}
                    </span>
                  </span>
                  <span className="text-[12px] leading-[1.45] text-muted">{step.description}</span>
                  {!step.done ? (
                    <span className="mt-auto flex items-center gap-1 pt-1 text-[12px] font-medium text-primary">
                      {isNext ? "Start here" : "Do this"}
                      <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </Card>
  );
}
