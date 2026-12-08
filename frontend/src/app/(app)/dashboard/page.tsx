"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  FileText,
  Plus,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useAuth } from "@/lib/providers/auth-provider";
import { useApi } from "@/lib/hooks/use-api";
import { useRouter } from "next/navigation";
import { GettingStarted } from "@/components/finance/getting-started";
import type {
  AccountingPeriod,
  FinancialAccount,
  InvoiceSummary,
  JournalListItem,
  Paged,
  Transaction,
  TrialBalance,
} from "@/lib/api/types";
import {
  addMonthsIso,
  formatDate,
  formatMoney,
  monthStartIso,
  parseMoney,
  todayIso,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { MoneyDisplay, PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { CashflowChart, type CashflowPoint } from "@/components/charts/cashflow-chart";
import { PeriodStatusBadge, TransactionStatusBadge } from "@/components/finance/status";
import { NoCompany } from "@/components/finance/states";

function monthLabel(iso: string): string {
  const date = new Date(`${iso}-01T00:00:00`);
  return new Intl.DateTimeFormat("en-GB", { month: "short" }).format(date);
}

export default function DashboardPage() {
  const router = useRouter();
  const { me } = useAuth();
  const { entity, currency, can, ready } = useOrg();
  const entityId = entity?.id ?? null;
  const today = todayIso();
  const from = addMonthsIso(monthStartIso(), -5);

  const accounts = useApi<FinancialAccount[]>(
    entityId && can("accounts.view") ? `/legal-entities/${entityId}/financial-accounts` : null,
  );
  const transactions = useApi<Paged<Transaction>>(
    entityId && can("transactions.view")
      ? `/legal-entities/${entityId}/transactions?from=${from}&to=${today}&pageSize=200`
      : null,
  );
  const invoices = useApi<Paged<InvoiceSummary>>(
    entityId && can("receivables.view")
      ? `/legal-entities/${entityId}/invoices?status=ISSUED&pageSize=200`
      : null,
  );
  const bills = useApi<Paged<InvoiceSummary>>(
    entityId && can("payables.view")
      ? `/legal-entities/${entityId}/bills?status=ISSUED&pageSize=200`
      : null,
  );
  const trialBalance = useApi<TrialBalance>(
    entityId && can("reports.view") ? `/legal-entities/${entityId}/reports/trial-balance` : null,
  );
  const periods = useApi<AccountingPeriod[]>(
    entityId && can("accounting.view") ? `/legal-entities/${entityId}/periods` : null,
  );
  const drafts = useApi<Paged<JournalListItem>>(
    entityId && can("accounting.view")
      ? `/legal-entities/${entityId}/journals?status=DRAFT&pageSize=1`
      : null,
  );

  const cash = useMemo(() => {
    const rows = accounts.data ?? [];
    return {
      total: rows.reduce((sum, account) => sum + parseMoney(account.balance), 0),
      rows,
    };
  }, [accounts.data]);

  const series = useMemo<CashflowPoint[]>(() => {
    const buckets = new Map<string, { income: number; expense: number }>();
    const keys: string[] = [];
    for (let index = 5; index >= 0; index -= 1) {
      const month = addMonthsIso(monthStartIso(), -index).slice(0, 7);
      keys.push(month);
      buckets.set(month, { income: 0, expense: 0 });
    }
    for (const item of transactions.data?.items ?? []) {
      if (item.status !== "POSTED" || item.type === "TRANSFER") continue;
      const key = item.transactionDate.slice(0, 7);
      const bucket = buckets.get(key);
      if (!bucket) continue;
      if (item.type === "INCOME") bucket.income += parseMoney(item.amount);
      else bucket.expense += parseMoney(item.amount);
    }
    return keys.map((key) => ({
      label: monthLabel(key),
      income: buckets.get(key)?.income ?? 0,
      expense: buckets.get(key)?.expense ?? 0,
    }));
  }, [transactions.data]);

  const thisMonth = useMemo(() => {
    const key = today.slice(0, 7);
    const items = (transactions.data?.items ?? []).filter(
      (item) => item.status === "POSTED" && item.transactionDate.slice(0, 7) === key && item.type !== "TRANSFER",
    );
    const income = items.filter((i) => i.type === "INCOME").reduce((s, i) => s + parseMoney(i.amount), 0);
    const expense = items.filter((i) => i.type === "EXPENSE").reduce((s, i) => s + parseMoney(i.amount), 0);
    return { income, expense, net: income - expense };
  }, [transactions.data, today]);

  const pl = useMemo(() => {
    const rows = trialBalance.data?.accounts ?? [];
    const revenue = rows
      .filter((row) => row.type === "REVENUE")
      .reduce((sum, row) => sum + parseMoney(row.credit) - parseMoney(row.debit), 0);
    const expenses = rows
      .filter((row) => row.type === "EXPENSE")
      .reduce((sum, row) => sum + parseMoney(row.debit) - parseMoney(row.credit), 0);
    return { revenue, expenses, profit: revenue - expenses };
  }, [trialBalance.data]);

  const receivables = useMemo(() => {
    const rows = invoices.data?.items ?? [];
    return {
      total: rows.reduce((sum, row) => sum + parseMoney(row.balanceDue), 0),
      overdue: rows.filter((row) => row.overdueDays > 0).length,
      count: invoices.data?.total ?? rows.length,
    };
  }, [invoices.data]);

  const payables = useMemo(() => {
    const rows = bills.data?.items ?? [];
    return {
      total: rows.reduce((sum, row) => sum + parseMoney(row.balanceDue), 0),
      overdue: rows.filter((row) => row.overdueDays > 0).length,
      count: bills.data?.total ?? rows.length,
    };
  }, [bills.data]);

  const openPeriod = useMemo(
    () => (periods.data ?? []).find((period) => period.status === "OPEN") ?? null,
    [periods.data],
  );
  const periodNeedsClose = openPeriod ? openPeriod.endDate < today : false;
  const recent = (transactions.data?.items ?? [])
    .slice()
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
    .slice(0, 6);

  if (!ready) {
    return <NoCompany />;
  }

  const loading = accounts.isLoading && !accounts.data;
  const firstName = me?.user.fullName.split(/\s+/)[0] ?? "there";
  const lastMonth = series[series.length - 2] ?? null;
  const attention = [
    {
      label: "Overdue invoices",
      value: receivables.overdue,
      icon: FileText,
      href: "/sales/invoices",
      show: can("receivables.view"),
    },
    {
      label: "Overdue bills",
      value: payables.overdue,
      icon: ReceiptText,
      href: "/purchases/bills",
      show: can("payables.view"),
    },
    {
      label: "Draft journals",
      value: drafts.data?.total ?? 0,
      icon: BookOpen,
      href: "/accounting/journals",
      show: can("accounting.view"),
    },
    {
      label: periodNeedsClose ? "Period to close" : "Periods to close",
      value: periodNeedsClose ? 1 : 0,
      icon: CalendarRange,
      href: "/accounting/periods",
      show: can("accounting.view"),
    },
  ].filter((item) => item.show);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={formatDate(today, "long")}
        title={`Welcome back, ${firstName}`}
        actions={
          <>
            {can("transactions.create") ? (
              <Button variant="secondary" onClick={() => router.push("/transactions?new=1")}>
                <Plus className="size-4" />
                Record transaction
              </Button>
            ) : null}
            {can("receivables.manage") ? (
              <Button variant="primary" onClick={() => router.push("/sales/invoices?new=1")}>
                <FileText className="size-4" />
                New invoice
              </Button>
            ) : null}
          </>
        }
      />

      <GettingStarted />

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-72 rounded-md lg:col-span-5" />
          <Skeleton className="h-72 rounded-md lg:col-span-7" />
          <Skeleton className="h-96 rounded-md lg:col-span-8" />
          <Skeleton className="h-96 rounded-md lg:col-span-4" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Cash position: the one violet tile on the page */}
            <section className="relative flex flex-col overflow-hidden rounded-md bg-primary p-6 text-white lg:col-span-5">
              <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full border border-white/20" />
              <div aria-hidden className="pointer-events-none absolute -right-8 top-16 size-44 rounded-full border border-white/15" />
              <div className="relative flex items-start justify-between gap-3">
                <span className="rounded-md border border-white/30 px-3 py-1 text-[12.5px]">Cash across accounts</span>
                <Link
                  href="/accounts"
                  aria-label="Open accounts"
                  className="grid size-10 place-items-center rounded-full border border-white/30 transition-colors hover:bg-white/10"
                >
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
              <MoneyDisplay
                value={cash.total}
                currency={currency}
                className="relative mt-8"
                symbolClassName="text-[20px] font-medium text-white/60"
                amountClassName="text-[44px] font-medium leading-none text-white sm:text-[52px]"
              />
              <p className="relative mt-3 text-[13px] text-white/75">
                {thisMonth.net >= 0 ? "Net in" : "Net out"}{" "}
                <span className="money font-medium text-white">{formatMoney(Math.abs(thisMonth.net), currency)}</span>{" "}
                this month
              </p>
              <div className="relative mt-auto space-y-1 pt-6">
                {cash.rows.slice(0, 3).map((account) => (
                  <Link
                    key={account.id}
                    href="/accounts"
                    className="flex items-center justify-between gap-3 rounded-md bg-white/10 px-4 py-2.5 text-[13px] transition-colors hover:bg-white/15"
                  >
                    <span className="min-w-0 truncate">
                      {account.name}
                      <span className="ml-2 text-[11.5px] capitalize text-white/60">
                        {account.kind.replace("_", " ").toLowerCase()}
                      </span>
                    </span>
                    <span className="money shrink-0 font-medium">{formatMoney(account.balance, currency)}</span>
                  </Link>
                ))}
                {cash.rows.length === 0 ? (
                  <p className="rounded-md bg-white/10 px-4 py-3 text-[13px] text-white/80">
                    No bank, cash or MoMo accounts yet.
                  </p>
                ) : null}
              </div>
            </section>

            <div className="grid gap-4 lg:col-span-7">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label="Money in"
                  hint="This month"
                  value={formatMoney(thisMonth.income, currency)}
                  change={percentChange(thisMonth.income, lastMonth?.income)}
                  goodWhenUp
                />
                <StatCard
                  label="Money out"
                  hint="This month"
                  value={formatMoney(thisMonth.expense, currency)}
                  change={percentChange(thisMonth.expense, lastMonth?.expense)}
                />
                <StatCard
                  label="Owed to you"
                  hint={`${receivables.count} unpaid invoice${receivables.count === 1 ? "" : "s"}`}
                  value={formatMoney(receivables.total, currency)}
                />
              </div>

              {attention.length ? (
                <Card className="p-2">
                  <div className="flex items-center justify-between px-4 pb-1 pt-3">
                    <h2 className="font-display text-[17px] font-medium tracking-[-0.02em]">Needs attention</h2>
                    <Link href="/reports" className="flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                      Reports <ArrowRight className="size-3.5" />
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                    {attention.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.label}
                          href={item.href}
                          className="group rounded-md p-3.5 transition-colors hover:bg-surface-2"
                        >
                          <span
                            className={cn(
                              "grid size-9 place-items-center rounded-full",
                              item.value > 0 ? "bg-warning-soft text-warning" : "bg-surface-2 text-faint group-hover:bg-surface",
                            )}
                          >
                            <Icon className="size-4" />
                          </span>
                          <p className="money mt-3 font-display text-[26px] font-medium leading-none tracking-[-0.03em]">
                            {item.value}
                          </p>
                          <p className="mt-1 truncate text-[12.5px] text-muted">{item.label}</p>
                        </Link>
                      );
                    })}
                  </div>
                </Card>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <CardHeader
                title="Cash flow"
                description="Money in and out, last six months"
                action={
                  <div className="flex items-center gap-4 text-[12.5px] text-muted">
                    <span className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-full bg-primary" /> Money in
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-full bg-accent" /> Money out
                    </span>
                  </div>
                }
              />
              <CardBody className="pt-4">
                {transactions.isLoading && !transactions.data ? (
                  <Skeleton className="h-64 w-full rounded-md" />
                ) : (
                  <CashflowChart points={series} currency={currency} />
                )}
              </CardBody>
            </Card>

            <Card className="flex flex-col lg:col-span-4">
              <CardHeader
                title="Year to date"
                description="From the trial balance"
                action={
                  trialBalance.data ? (
                    <Badge tone={trialBalance.data.totals.balanced ? "success" : "danger"} dot>
                      {trialBalance.data.totals.balanced ? "Balanced" : "Out of balance"}
                    </Badge>
                  ) : null
                }
              />
              <CardBody className="flex flex-1 flex-col pt-2">
                <ProfitGauge revenue={pl.revenue} expenses={pl.expenses}>
                  <p
                    className={cn(
                      "money font-display text-[30px] font-medium leading-none tracking-[-0.035em]",
                      pl.profit < 0 && "text-danger",
                    )}
                  >
                    {formatMoney(pl.profit, currency)}
                  </p>
                  <p className="mt-1.5 text-[12.5px] text-muted">Net profit</p>
                </ProfitGauge>
                <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
                  {[
                    { label: "Revenue", value: pl.revenue, dot: "bg-primary" },
                    { label: "Expenses", value: pl.expenses, dot: "bg-accent" },
                  ].map((row) => (
                    <div key={row.label} className="rounded-md bg-surface-2 px-4 py-3">
                      <p className="flex items-center gap-1.5 text-[12px] text-muted">
                        <span className={cn("size-2 rounded-full", row.dot)} />
                        {row.label}
                      </p>
                      <p className="money mt-1 truncate text-[15px] font-medium">{formatMoney(row.value, currency)}</p>
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="overflow-hidden lg:col-span-8">
              <CardHeader
                title="Recent transactions"
                description="Latest activity across your accounts"
                action={
                  <Link href="/transactions">
                    <Button size="sm" variant="secondary">
                      View all <ChevronRight className="size-3.5" />
                    </Button>
                  </Link>
                }
              />
              <div className="mt-4">
                <Table>
                  <THead>
                    <tr>
                      <Th>Description</Th>
                      <Th>Date</Th>
                      <Th>Account</Th>
                      <Th>Status</Th>
                      <Th numeric>Amount</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {recent.map((tx) => (
                      <Tr key={tx.id}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <span
                              className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-full",
                                tx.type === "INCOME"
                                  ? "bg-primary-soft text-primary"
                                  : tx.type === "EXPENSE"
                                    ? "bg-accent-soft text-accent"
                                    : "bg-surface-2 text-muted",
                              )}
                            >
                              {tx.type === "INCOME" ? (
                                <ArrowDownLeft className="size-4" />
                              ) : tx.type === "EXPENSE" ? (
                                <ArrowUpRight className="size-4" />
                              ) : (
                                <ArrowLeftRight className="size-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="max-w-[220px] truncate text-[13.5px] font-medium">{tx.description}</div>
                              <div className="text-[12px] text-faint">
                                {tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}
                                {tx.counterparty ? ` · ${tx.counterparty}` : ""}
                              </div>
                            </div>
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap text-[13px] text-muted">{formatDate(tx.transactionDate)}</Td>
                        <Td className="whitespace-nowrap text-[13px] text-muted">{tx.financialAccount.name}</Td>
                        <Td>
                          <TransactionStatusBadge status={tx.status} />
                        </Td>
                        <Td numeric className={cn("font-medium", tx.type === "INCOME" ? "text-success" : "text-foreground")}>
                          {tx.type === "INCOME" ? "+" : tx.type === "EXPENSE" ? "−" : ""}
                          {formatMoney(tx.amount, currency)}
                        </Td>
                      </Tr>
                    ))}
                    {!transactions.isLoading && recent.length === 0 ? (
                      <TableEmpty colSpan={5}>
                        No transactions yet. Record your first entry to see it here.
                      </TableEmpty>
                    ) : null}
                  </TBody>
                </Table>
              </div>
            </Card>

            <Card className="lg:col-span-4">
              <CardHeader
                title="Books at a glance"
                action={openPeriod ? <PeriodStatusBadge status={openPeriod.status} /> : null}
              />
              <CardBody className="space-y-2 pt-4">
                {openPeriod ? (
                  <div className="mb-3 rounded-md bg-ink p-4 text-ink-foreground">
                    <p className="text-[12px] text-ink-muted">Current period</p>
                    <p className="mt-1 font-display text-[18px] font-medium tracking-[-0.02em]">{openPeriod.name}</p>
                    <p className="mt-1 text-[12px] text-ink-muted">
                      {formatDate(openPeriod.startDate)} – {formatDate(openPeriod.endDate)} · {openPeriod.postedJournals} posted
                    </p>
                  </div>
                ) : null}
                {[
                  { label: "Unpaid invoices", value: receivables.count, href: "/sales/invoices", icon: FileText, show: can("receivables.view") },
                  { label: "Open bills", value: payables.count, href: "/purchases/bills", icon: ReceiptText, show: can("payables.view") },
                  { label: "Chart of accounts", value: null, href: "/accounting/chart-of-accounts", icon: Wallet, show: can("accounting.view") },
                ]
                  .filter((item) => item.show)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="flex items-center gap-3 rounded-md px-2 py-2 text-[13.5px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
                      >
                        <span className="grid size-9 place-items-center rounded-full bg-surface-2">
                          <Icon className="size-4 text-faint" />
                        </span>
                        <span className="flex-1">{item.label}</span>
                        {item.value !== null ? <span className="money font-medium text-foreground">{item.value}</span> : null}
                        <ChevronRight className="size-4 text-faint" />
                      </Link>
                    );
                  })}
                <div className="mt-2 flex items-start gap-2.5 rounded-md bg-primary-soft px-4 py-3 text-[12.5px] leading-5 text-primary">
                  {trialBalance.data?.totals.balanced ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  )}
                  <span>
                    {trialBalance.data?.totals.balanced
                      ? "Debits and credits agree at the latest trial balance."
                      : "The trial balance is not available yet, or the books are out of balance."}
                  </span>
                </div>
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

/** Change against last month, or null when last month had nothing to compare with. */
function percentChange(current: number, previous: number | undefined): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

function StatCard({
  label,
  hint,
  value,
  change = null,
  goodWhenUp = false,
}: {
  label: string;
  hint: string;
  value: string;
  change?: number | null;
  goodWhenUp?: boolean;
}) {
  const up = change !== null && change >= 0;
  const good = change !== null && up === goodWhenUp;
  return (
    <Card className="flex min-w-0 flex-col p-5">
      <p className="text-[14px] font-medium">{label}</p>
      <p className="money mt-6 truncate font-display text-[26px] font-medium leading-none tracking-[-0.035em]" title={value}>
        {value}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-faint">
        {change !== null ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 font-medium",
              good ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
            )}
          >
            {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(change).toFixed(1)}%
          </span>
        ) : null}
        <span className="truncate">{change !== null ? "vs last month" : hint}</span>
      </div>
    </Card>
  );
}

/** Half-ring: how revenue splits into expenses (coral) and what is left as profit (violet). */
function ProfitGauge({
  revenue,
  expenses,
  children,
}: {
  revenue: number;
  expenses: number;
  children: ReactNode;
}) {
  const spent = revenue > 0 ? Math.min(expenses / revenue, 1) * 100 : 0;
  const kept = revenue > 0 ? Math.max(100 - spent, 0) : 0;
  const gap = spent > 0 && kept > 0 ? 3 : 0;
  const arc = "M 20 110 A 90 90 0 0 1 200 110";
  return (
    <div className="relative mx-auto w-full max-w-[280px]">
      <svg viewBox="0 0 220 124" className="h-auto w-full" aria-hidden>
        <path d={arc} pathLength={100} fill="none" stroke="var(--surface-2)" strokeWidth="18" strokeLinecap="round" />
        {spent > 0 ? (
          <path
            d={arc}
            pathLength={100}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="18"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(spent - gap, 0.1)} 100`}
          />
        ) : null}
        {kept > 0 ? (
          <path
            d={arc}
            pathLength={100}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="18"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(kept - gap, 0.1)} 100`}
            strokeDashoffset={-(spent + gap)}
          />
        ) : null}
      </svg>
      <div className="absolute inset-x-0 bottom-1 text-center">{children}</div>
    </div>
  );
}
