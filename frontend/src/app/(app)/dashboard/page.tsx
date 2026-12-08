"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  CalendarRange,
  ChevronRight,
  FileText,
  Landmark,
  Plus,
  ReceiptText,
  Smartphone,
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
  formatCompact,
  formatDate,
  formatMoney,
  monthStartIso,
  parseMoney,
  todayIso,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoneyDisplay, PageHeader, Skeleton } from "@/components/ui/misc";
import { Table, TableWrap, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { IconDisc, LegendRow, Meter, Panel, StatCard } from "@/components/ui/stat-card";
import { CashflowChart, type CashflowPoint } from "@/components/charts/cashflow-chart";
import { TransactionStatusBadge } from "@/components/finance/status";
import { NoCompany } from "@/components/finance/states";

/** Dashboard lists stay short; anything longer links to its full page. */
const ACCOUNT_LIMIT = 5;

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

  // Largest balances first; the full list lives on the accounts page.
  const topAccounts = cash.rows
    .slice()
    .sort((a, b) => parseMoney(b.balance) - parseMoney(a.balance))
    .slice(0, ACCOUNT_LIMIT);

  const kindIcon = (kind: string) =>
    kind === "BANK" ? <Landmark /> : kind === "MOBILE_MONEY" ? <Smartphone /> : <Banknote />;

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
          <Skeleton className="h-52 lg:col-span-4" />
          <Skeleton className="h-52 lg:col-span-8" />
          <Skeleton className="h-96 lg:col-span-8" />
          <Skeleton className="h-96 lg:col-span-4" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Cash position: the one violet tile on the page */}
            <Link
              href="/accounts"
              className="group relative flex min-h-52 flex-col overflow-hidden rounded-[var(--radius-card)] bg-primary p-6 text-white lg:col-span-4"
            >
              <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full border border-white/20" />
              <div aria-hidden className="pointer-events-none absolute -right-6 top-20 size-40 rounded-full border border-white/15" />
              <div className="relative flex items-start justify-between gap-3">
                <span className="rounded-lg border border-white/30 px-2.5 py-1 text-[12.5px]">Cash across accounts</span>
                <span className="grid size-9 place-items-center rounded-full border border-white/30 transition-colors group-hover:bg-white/15">
                  <ArrowUpRight className="size-4" />
                </span>
              </div>
              <MoneyDisplay
                value={cash.total}
                currency={currency}
                className="relative mt-auto pt-8"
                symbolClassName="text-[18px] font-medium text-white/60"
                amountClassName="text-[40px] font-medium leading-none text-white"
              />
              <p className="relative mt-3 text-[13px] text-white/75">
                {thisMonth.net >= 0 ? "Net in" : "Net out"}{" "}
                <span className="money font-medium text-white">{formatMoney(Math.abs(thisMonth.net), currency)}</span> this month
              </p>
            </Link>

            <div className="grid gap-4 sm:grid-cols-3 lg:col-span-8">
              <StatCard
                label="Money in"
                icon={<ArrowDownLeft />}
                tone="primary"
                info="Posted income this month, transfers excluded"
                value={formatMoney(thisMonth.income, currency)}
                trend={series.map((point) => point.income)}
                change={percentChange(thisMonth.income, lastMonth?.income)}
                changeLabel="vs last month"
                hint={lastMonth?.income ? undefined : "This month"}
              />
              <StatCard
                label="Money out"
                icon={<ArrowUpRight />}
                tone="accent"
                info="Posted expenses this month, transfers excluded"
                value={formatMoney(thisMonth.expense, currency)}
                trend={series.map((point) => point.expense)}
                change={percentChange(thisMonth.expense, lastMonth?.expense)}
                goodWhenUp={false}
                hint={lastMonth?.expense ? undefined : "This month"}
              />
              <StatCard
                label="Owed to you"
                icon={<FileText />}
                tone="info"
                info="Balance due on issued invoices"
                value={formatMoney(receivables.total, currency)}
                hint={
                  <>
                    {receivables.count} unpaid
                    {receivables.overdue ? <span className="text-danger"> · {receivables.overdue} overdue</span> : null}
                  </>
                }
              />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Panel
              className="lg:col-span-8"
              title="Cash flow · last 6 months"
              info="Posted income and expenses by month"
              action={
                <div className="flex items-center gap-4 text-muted">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-primary" /> Money in
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-accent" /> Money out
                  </span>
                </div>
              }
            >
              {transactions.isLoading && !transactions.data ? (
                <Skeleton className="h-64 w-full" />
              ) : (
                <CashflowChart points={series} currency={currency} />
              )}
            </Panel>

            <Panel
              className="lg:col-span-4"
              title="Year to date"
              info="Revenue and expense accounts from the trial balance"
              bodyClassName="flex flex-col p-4"
              action={
                trialBalance.data ? (
                  <Badge tone={trialBalance.data.totals.balanced ? "success" : "danger"} dot>
                    {trialBalance.data.totals.balanced ? "Balanced" : "Out of balance"}
                  </Badge>
                ) : null
              }
            >
              <ProfitGauge revenue={pl.revenue} expenses={pl.expenses}>
                <p
                  title={formatMoney(pl.profit, currency)}
                  className={cn(
                    "money font-mono text-[26px] font-medium leading-none tracking-[-0.03em]",
                    pl.profit < 0 && "text-danger",
                  )}
                >
                  {formatCompact(pl.profit, currency)}
                </p>
                <p className="mt-1.5 font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">Net profit</p>
              </ProfitGauge>
              <div className="mt-3 border-t border-line pt-2">
                <LegendRow color="var(--primary)" label="Revenue" value={formatCompact(pl.revenue, currency)} />
                <LegendRow
                  color="var(--accent)"
                  label="Expenses"
                  value={formatCompact(pl.expenses, currency)}
                  share={pl.revenue > 0 ? (pl.expenses / pl.revenue) * 100 : null}
                />
                <LegendRow
                  color="var(--line-strong)"
                  label="Margin"
                  value={pl.revenue > 0 ? `${Math.round((pl.profit / pl.revenue) * 100)}%` : "—"}
                />
              </div>
            </Panel>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-12">
            <Panel
              className="lg:col-span-8"
              title="Recent transactions"
              bodyClassName="p-0"
              action={
                <Link href="/transactions" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                  View all <ChevronRight className="size-3.5" />
                </Link>
              }
            >
              <TableWrap>
                <Table>
                  <THead>
                    <tr>
                      <Th>Description</Th>
                      <Th>Date</Th>
                      <Th>Status</Th>
                      <Th numeric>Amount</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {recent.map((tx) => (
                      <Tr key={tx.id}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <IconDisc tone={tx.type === "INCOME" ? "primary" : tx.type === "EXPENSE" ? "accent" : "neutral"}>
                              {tx.type === "INCOME" ? <ArrowDownLeft /> : tx.type === "EXPENSE" ? <ArrowUpRight /> : <ArrowLeftRight />}
                            </IconDisc>
                            <div className="min-w-0">
                              <div className="max-w-[240px] truncate text-[13.5px] font-medium">{tx.description}</div>
                              <div className="max-w-[240px] truncate text-[12px] text-faint">
                                {tx.counterparty ? `${tx.counterparty} · ` : ""}
                                {tx.financialAccount.name}
                              </div>
                            </div>
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap text-[13px] text-muted">{formatDate(tx.transactionDate)}</Td>
                        <Td>
                          <TransactionStatusBadge status={tx.status} />
                        </Td>
                        <Td numeric className={cn("whitespace-nowrap font-mono font-medium", tx.type === "INCOME" ? "text-success" : "text-foreground")}>
                          {tx.type === "INCOME" ? "+" : tx.type === "EXPENSE" ? "−" : ""}
                          {formatMoney(tx.amount, currency)}
                        </Td>
                      </Tr>
                    ))}
                    {!transactions.isLoading && recent.length === 0 ? (
                      <TableEmpty colSpan={4}>
                        No transactions yet. Record your first entry to see it here.
                      </TableEmpty>
                    ) : null}
                  </TBody>
                </Table>
              </TableWrap>
            </Panel>

            <div className="grid gap-4 lg:col-span-4">
              <Panel
                title={`Cash by account${cash.rows.length > ACCOUNT_LIMIT ? ` · top ${ACCOUNT_LIMIT}` : ""}`}
                info="Share of total cash held in each account"
                bodyClassName="p-2"
                action={
                  can("accounts.view") ? (
                    <Link href="/accounts" className="font-medium text-primary hover:underline">
                      {cash.rows.length > ACCOUNT_LIMIT ? `All ${cash.rows.length}` : "Manage"}
                    </Link>
                  ) : null
                }
              >
                {topAccounts.map((account) => {
                  const balance = parseMoney(account.balance);
                  const share = cash.total > 0 ? Math.max((balance / cash.total) * 100, 0) : 0;
                  return (
                    <Link
                      key={account.id}
                      href="/accounts"
                      className="block rounded-lg px-2.5 py-2.5 transition-colors hover:bg-surface-2"
                    >
                      <span className="flex items-center gap-3">
                        <IconDisc tone="neutral" size="sm">{kindIcon(account.kind)}</IconDisc>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium">{account.name}</span>
                          <span className="block truncate text-[12px] capitalize text-faint">
                            {account.kind.replace("_", " ").toLowerCase()}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="money block font-mono text-[13px] font-medium">{formatMoney(account.balance, currency)}</span>
                          <span className="block font-mono text-[11.5px] text-faint">{Math.round(share)}%</span>
                        </span>
                      </span>
                      <Meter value={share} tone="primary" className="mt-2 h-1.5" label={`${account.name} share of cash`} />
                    </Link>
                  );
                })}
                {cash.rows.length === 0 ? (
                  <p className="px-2 py-2 text-[13px] text-muted">No bank, cash or MoMo accounts yet.</p>
                ) : null}
              </Panel>

              {attention.length ? (
                <Panel
                  title="Needs attention"
                  info={openPeriod ? `Open period: ${openPeriod.name}` : undefined}
                  bodyClassName="p-2"
                >
                  {attention.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.label}
                        href={item.href}
                        className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors hover:bg-surface-2"
                      >
                        <IconDisc tone={item.value > 0 ? "warning" : "neutral"} size="sm">
                          <Icon />
                        </IconDisc>
                        <span className={cn("flex-1", item.value > 0 ? "text-foreground" : "text-muted")}>{item.label}</span>
                        <span className={cn("money font-mono font-medium", item.value > 0 ? "text-warning" : "text-faint")}>{item.value}</span>
                        <ChevronRight className="size-4 text-faint" />
                      </Link>
                    );
                  })}
                </Panel>
              ) : null}
            </div>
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
    <div className="relative mx-auto w-full max-w-[300px]">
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
      <div className="absolute inset-x-10 bottom-1 text-center">{children}</div>
    </div>
  );
}
