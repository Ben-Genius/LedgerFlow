"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  FileText,
  Landmark,
  Plus,
  ReceiptText,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useAuth } from "@/lib/providers/auth-provider";
import { useApi } from "@/lib/hooks/use-api";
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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={formatDate(today, "long")}
        title={`Good to see you, ${firstName}`}
        description="A clear view of cash, work to close, and the health of your books."
        actions={
          <>
            {can("transactions.create") ? (
              <Link href="/transactions?new=1">
                <Button variant="secondary">
                  <Plus className="size-3.5" />
                  Record entry
                </Button>
              </Link>
            ) : null}
            {can("receivables.manage") ? (
              <Link href="/sales/invoices?new=1">
                <Button variant="primary">
                  <FileText className="size-3.5" />
                  New invoice
                </Button>
              </Link>
            ) : null}
          </>
        }
      />

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-60 lg:col-span-5" />
          <Skeleton className="h-60 lg:col-span-4" />
          <Skeleton className="h-60 lg:col-span-3" />
          <Skeleton className="h-80 lg:col-span-8" />
          <Skeleton className="h-80 lg:col-span-4" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Cash position */}
            <Card className="relative overflow-hidden lg:col-span-5">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_180px_at_100%_0%,var(--primary-soft),transparent_70%)]" />
              <CardBody className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-faint">
                      Cash across accounts
                    </p>
                    <MoneyDisplay
                      value={cash.total}
                      currency={currency}
                      className="mt-2"
                      symbolClassName="text-[17px] font-medium"
                      amountClassName="text-[34px] font-semibold tracking-[-0.03em]"
                    />
                  </div>
                  <span className="flex size-9 items-center justify-center rounded-[10px] border border-line bg-surface text-primary shadow-sm">
                    <Landmark className="size-4" />
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
                  <Badge tone={thisMonth.net >= 0 ? "success" : "danger"} dot>
                    {thisMonth.net >= 0 ? "Net in" : "Net out"} {formatMoney(Math.abs(thisMonth.net), currency)}
                  </Badge>
                  <span className="text-faint">this month</span>
                </div>
                <div className="mt-4 space-y-1.5 border-t border-line pt-3">
                  {cash.rows.slice(0, 3).map((account) => (
                    <Link
                      key={account.id}
                      href="/accounts"
                      className="flex items-center justify-between gap-3 rounded-[7px] px-1 py-1 text-[12.5px] transition-colors hover:bg-surface-2"
                    >
                      <span className="min-w-0 truncate text-muted">
                        {account.name}
                        <span className="ml-2 text-[10.5px] uppercase tracking-wider text-faint">
                          {account.kind.replace("_", " ")}
                        </span>
                      </span>
                      <span className="money shrink-0 text-foreground">{formatMoney(account.balance, currency)}</span>
                    </Link>
                  ))}
                  {cash.rows.length === 0 ? (
                    <p className="py-1 text-[12px] text-muted">No bank, cash or MoMo accounts yet.</p>
                  ) : null}
                </div>
              </CardBody>
            </Card>

            {/* Money in / out */}
            <Card className="lg:col-span-4">
              <CardHeader title="Money in & out" description="Posted transactions this month" />
              <CardBody className="space-y-4 pt-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-success-soft text-success">
                    <ArrowDownLeft className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] text-faint">Money in</p>
                    <p className="money text-[19px] font-semibold tracking-[-0.02em]">
                      {formatMoney(thisMonth.income, currency)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-accent-soft text-accent">
                    <ArrowUpRight className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] text-faint">Money out</p>
                    <p className="money text-[19px] font-semibold tracking-[-0.02em]">
                      {formatMoney(thisMonth.expense, currency)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-[9px] bg-surface-2 px-3 py-2 text-[12px]">
                  <span className="text-muted">Net movement</span>
                  <span className={cn("money font-medium", thisMonth.net >= 0 ? "text-success" : "text-danger")}>
                    {formatMoney(thisMonth.net, currency)}
                  </span>
                </div>
              </CardBody>
            </Card>

            {/* Work queue */}
            <Card className="lg:col-span-3">
              <CardHeader title="Needs attention" description="The work still open" />
              <div className="mt-2 divide-y divide-line px-2">
                {[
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
                    label: periodNeedsClose ? "Period to close" : "Open period",
                    value: periodNeedsClose ? 1 : 0,
                    icon: CalendarRange,
                    href: "/accounting/periods",
                    show: can("accounting.view"),
                  },
                ]
                  .filter((item) => item.show)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.label}
                        href={item.href}
                        className="group flex items-center gap-2.5 px-2 py-2.5 transition-colors hover:bg-surface-2"
                      >
                        <Icon className="size-3.5 text-faint" />
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted group-hover:text-foreground">
                          {item.label}
                        </span>
                        <span
                          className={cn(
                            "money rounded-full px-1.5 py-0.5 text-[11px] font-medium",
                            item.value > 0
                              ? "bg-warning-soft text-warning"
                              : "bg-surface-2 text-faint",
                          )}
                        >
                          {item.value}
                        </span>
                      </Link>
                    );
                  })}
              </div>
              <div className="px-4 pb-3 pt-1">
                <Link href="/reports" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
                  Open reports <ArrowRight className="size-3" />
                </Link>
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* Cashflow chart */}
            <Card className="lg:col-span-8">
              <CardHeader
                title="Cash flow"
                description="Money in and out, last six months"
                action={
                  <div className="flex items-center gap-3 text-[11.5px] text-muted">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-4 rounded-full bg-primary" /> In
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-4 rounded-full bg-accent" /> Out
                    </span>
                  </div>
                }
              />
              <CardBody className="pt-3">
                {transactions.isLoading && !transactions.data ? (
                  <Skeleton className="h-52 w-full" />
                ) : (
                  <CashflowChart points={series} currency={currency} />
                )}
              </CardBody>
            </Card>

            {/* Profit summary */}
            <Card className="lg:col-span-4">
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
              <CardBody className="space-y-4 pt-4">
                {[
                  { label: "Revenue", value: pl.revenue, tone: "text-success" },
                  { label: "Expenses", value: pl.expenses, tone: "text-foreground" },
                ].map((row) => (
                  <div key={row.label}>
                    <p className="text-[11.5px] text-faint">{row.label}</p>
                    <p className={cn("money mt-0.5 text-[19px] font-semibold tracking-[-0.02em]", row.tone)}>
                      {formatMoney(row.value, currency)}
                    </p>
                  </div>
                ))}
                <div className="rounded-[10px] border border-line bg-surface-2 px-3.5 py-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-muted">Net profit</span>
                    <TrendingUp className="size-3.5 text-primary" />
                  </div>
                  <p className={cn("money mt-1 text-[23px] font-semibold tracking-[-0.025em]", pl.profit >= 0 ? "text-primary" : "text-danger")}>
                    {formatMoney(pl.profit, currency)}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-faint">Receivable · Payable</span>
                  <span className="money text-muted">
                    {formatMoney(receivables.total, currency)} · {formatMoney(payables.total, currency)}
                  </span>
                </div>
              </CardBody>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="overflow-hidden lg:col-span-8">
              <CardHeader
                title="Recent activity"
                description="Latest transactions across your accounts"
                action={
                  <Link href="/transactions" className="text-[12px] font-medium text-primary hover:underline">
                    View all
                  </Link>
                }
              />
              <div className="mt-3">
                <Table>
                  <THead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Description</Th>
                      <Th>Account</Th>
                      <Th numeric>Amount</Th>
                      <Th>Status</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {recent.map((tx) => (
                      <Tr key={tx.id}>
                        <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(tx.transactionDate)}</Td>
                        <Td>
                          <div className="max-w-[240px] truncate text-[13px]">{tx.description}</div>
                          <div className="text-[11px] text-faint">
                            {tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}
                            {tx.counterparty ? ` · ${tx.counterparty}` : ""}
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap text-[12px] text-muted">{tx.financialAccount.name}</Td>
                        <Td numeric className={tx.type === "INCOME" ? "text-success" : tx.type === "EXPENSE" ? "text-foreground" : "text-info"}>
                          {tx.type === "INCOME" ? "+" : tx.type === "EXPENSE" ? "−" : ""}
                          {formatMoney(tx.amount, currency)}
                        </Td>
                        <Td>
                          <TransactionStatusBadge status={tx.status} />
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
                action={
                  openPeriod ? (
                    <PeriodStatusBadge status={openPeriod.status} />
                  ) : null
                }
              />
              <CardBody className="space-y-3 pt-4">
                {openPeriod ? (
                  <div className="rounded-[10px] border border-line p-3">
                    <p className="text-[11.5px] text-faint">Current period</p>
                    <p className="mt-0.5 text-[13.5px] font-medium">{openPeriod.name}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      {formatDate(openPeriod.startDate)} – {formatDate(openPeriod.endDate)} ·{" "}
                      {openPeriod.postedJournals} posted
                    </p>
                  </div>
                ) : null}
                {[
                  { label: "Unpaid invoices", value: receivables.count, href: "/sales/invoices", icon: FileText },
                  { label: "Open bills", value: payables.count, href: "/purchases/bills", icon: ReceiptText },
                  { label: "Chart of accounts", value: null, href: "/accounting/chart-of-accounts", icon: Wallet },
                ]
                  .filter((item) => item.href !== "/sales/invoices" || can("receivables.view"))
                  .filter((item) => item.href !== "/purchases/bills" || can("payables.view"))
                  .filter((item) => item.href !== "/accounting/chart-of-accounts" || can("accounting.view"))
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="flex items-center gap-2.5 rounded-[8px] px-1 py-1.5 text-[12.5px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
                      >
                        <Icon className="size-3.5 text-faint" />
                        <span className="flex-1">{item.label}</span>
                        {item.value !== null ? <span className="money text-faint">{item.value}</span> : null}
                        <ChevronRight className="size-3.5 text-faint" />
                      </Link>
                    );
                  })}
                <div className="flex items-start gap-2 rounded-[10px] bg-primary-soft/70 px-3 py-2.5 text-[12px] leading-5 text-primary">
                  {trialBalance.data?.totals.balanced ? (
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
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
