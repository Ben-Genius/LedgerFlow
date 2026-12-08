"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Download,
  Landmark,
  Scale,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import type {
  AccountType,
  GeneralLedger,
  GeneralLedgerRow,
  TrialBalance,
  TrialBalanceRow,
} from "@/lib/api/types";
import { formatDate, formatMoney, parseMoney, todayIso } from "@/lib/format";
import { TYPE_META, ACCOUNT_TYPES } from "@/lib/account-types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { AccountLedgerModal } from "@/components/finance/account-ledger-modal";

type Tab = "trial-balance" | "general-ledger";

function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function StatCard({
  label,
  value,
  icon,
  tone = "text-foreground",
  hint,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone?: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardBody className="flex items-center gap-3 py-3.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-muted ring-1 ring-inset ring-line">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-[0.06em] text-faint">{label}</p>
          <p className={cn("money mt-0.5 text-[17px] font-semibold tracking-[-0.02em]", tone)}>{value}</p>
          {hint ? <p className="text-[10.5px] text-faint">{hint}</p> : null}
        </div>
      </CardBody>
    </Card>
  );
}

export default function ReportsPage() {
  const { entity, currency, can, ready } = useOrg();
  const entityId = entity?.id ?? null;
  const today = todayIso();
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const [tab, setTab] = useState<Tab>("trial-balance");
  const [asOf, setAsOf] = useState(today);
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const [includeZero, setIncludeZero] = useState(false);
  const [ledgerAccount, setLedgerAccount] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const value = new URLSearchParams(window.location.search).get("tab");
    if (value === "general-ledger" || value === "trial-balance") setTab(value);
  }, []);

  function switchTab(next: string) {
    setTab(next as Tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState({}, "", url.toString());
    }
  }

  const trialBalance = useApi<TrialBalance>(
    entityId && can("reports.view")
      ? `/legal-entities/${entityId}/reports/trial-balance?asOf=${asOf}&includeZero=${includeZero}`
      : null,
  );
  const generalLedger = useApi<GeneralLedger>(
    entityId && can("reports.view")
      ? `/legal-entities/${entityId}/reports/general-ledger?from=${from}&to=${to}`
      : null,
  );

  const tbGroups = useMemo(() => {
    const rows = trialBalance.data?.accounts ?? [];
    return ACCOUNT_TYPES.map((type) => ({
      type,
      rows: rows.filter((row) => row.type === type),
    })).filter((group) => group.rows.length > 0);
  }, [trialBalance.data]);

  const glGroups = useMemo(() => {
    const rows = generalLedger.data?.accounts ?? [];
    return ACCOUNT_TYPES.map((type) => ({
      type,
      rows: rows.filter((row) => row.type === type),
    })).filter((group) => group.rows.length > 0);
  }, [generalLedger.data]);

  const revenue = useMemo(
    () =>
      (trialBalance.data?.accounts ?? [])
        .filter((row) => row.type === "REVENUE")
        .reduce((sum, row) => sum + parseMoney(row.credit) - parseMoney(row.debit), 0),
    [trialBalance.data],
  );
  const expenses = useMemo(
    () =>
      (trialBalance.data?.accounts ?? [])
        .filter((row) => row.type === "EXPENSE")
        .reduce((sum, row) => sum + parseMoney(row.debit) - parseMoney(row.credit), 0),
    [trialBalance.data],
  );

  if (!ready) return <NoCompany />;

  if (!can("reports.view")) {
    return (
      <div className="space-y-5">
        <PageHeader title="Reports" description="Trial balance and general ledger for your company." />
        <Card>
          <EmptyState
            icon={<Scale className="size-5" />}
            title="Reports are restricted"
            description="Your role cannot view financial reports. Ask an owner or accountant for access."
          />
        </Card>
      </div>
    );
  }

  function exportTrialBalance() {
    const data = trialBalance.data;
    if (!data) return;
    downloadCsv(
      `trial-balance-${data.asOf}.csv`,
      ["Code", "Account", "Type", "Debit", "Credit"],
      data.accounts.map((row: TrialBalanceRow) => [
        row.code,
        row.name,
        row.type,
        row.debit,
        row.credit,
      ]),
    );
  }

  function exportGeneralLedger() {
    const data = generalLedger.data;
    if (!data) return;
    downloadCsv(
      `general-ledger-${data.from}-${data.to}.csv`,
      ["Code", "Account", "Type", "Opening", "Debit", "Credit", "Closing"],
      data.accounts.map((row: GeneralLedgerRow) => [
        row.code,
        row.name,
        row.type,
        row.openingBalance,
        row.debit,
        row.credit,
        row.closingBalance,
      ]),
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description="Read the ledger the way an accountant does — balanced, signed and drillable."
        actions={
          tab === "trial-balance" ? (
            <Button variant="secondary" onClick={exportTrialBalance} disabled={!trialBalance.data}>
              <Download className="size-3.5" /> Export CSV
            </Button>
          ) : (
            <Button variant="secondary" onClick={exportGeneralLedger} disabled={!generalLedger.data}>
              <Download className="size-3.5" /> Export CSV
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={switchTab}
          items={[
            { value: "trial-balance", label: "Trial balance" },
            { value: "general-ledger", label: "General ledger" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
          {tab === "trial-balance" ? (
            <>
              <label htmlFor="as-of" className="text-faint">As of</label>
              <input
                id="as-of"
                type="date"
                value={asOf}
                onChange={(event) => setAsOf(event.target.value)}
                className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
              />
              <label className="ml-1 flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeZero}
                  onChange={(event) => setIncludeZero(event.target.checked)}
                  className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
                />
                Zero balances
              </label>
            </>
          ) : (
            <>
              <label htmlFor="gl-from" className="text-faint">From</label>
              <input
                id="gl-from"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
              />
              <span className="text-faint">to</span>
              <input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
              />
            </>
          )}
        </div>
      </div>

      {tab === "trial-balance" ? (
        <>
          {trialBalance.error ? (
            <ErrorBlock message={errorMessage(trialBalance.error)} onRetry={() => trialBalance.mutate()} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <StatCard
                  label="Total debits"
                  value={formatMoney(trialBalance.data?.totals.debit, currency)}
                  icon={<TrendingUp className="size-4" />}
                />
                <StatCard
                  label="Total credits"
                  value={formatMoney(trialBalance.data?.totals.credit, currency)}
                  icon={<TrendingDown className="size-4" />}
                />
                <StatCard
                  label="Difference"
                  value={formatMoney(
                    parseMoney(trialBalance.data?.totals.debit) - parseMoney(trialBalance.data?.totals.credit),
                    currency,
                  )}
                  icon={<Scale className="size-4" />}
                  tone={trialBalance.data?.totals.balanced ? "text-success" : "text-danger"}
                  hint={trialBalance.data?.totals.balanced ? "Balanced" : "Out of balance"}
                />
                <StatCard
                  label="Net profit (period)"
                  value={formatMoney(revenue - expenses, currency)}
                  icon={<Landmark className="size-4" />}
                  tone={revenue - expenses >= 0 ? "text-primary" : "text-danger"}
                  hint={`${formatMoney(revenue, currency)} revenue`}
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
                  <div>
                    <h2 className="text-[15px] font-semibold">Trial balance</h2>
                    <p className="text-[12px] text-muted">As of {formatDate(asOf, "long")}</p>
                  </div>
                  {trialBalance.data ? (
                    <Badge tone={trialBalance.data.totals.balanced ? "success" : "danger"} dot>
                      {trialBalance.data.totals.balanced ? "Debits equal credits" : "Not balanced"}
                    </Badge>
                  ) : null}
                </div>

                {trialBalance.isLoading && !trialBalance.data ? (
                  <div className="p-5"><Skeleton className="h-72 w-full" /></div>
                ) : tbGroups.length === 0 ? (
                  <EmptyState
                    icon={<Scale className="size-5" />}
                    title="Nothing posted yet"
                    description="Once journals are posted, accounts with balances appear here."
                  />
                ) : (
                  <Table>
                    <THead>
                      <tr>
                        <Th>Code</Th>
                        <Th>Account</Th>
                        <Th numeric>Debit</Th>
                        <Th numeric>Credit</Th>
                      </tr>
                    </THead>
                    <TBody>
                      {tbGroups.map((group) => {
                        const meta = TYPE_META[group.type as AccountType];
                        const debit = group.rows.reduce((sum, row) => sum + parseMoney(row.debit), 0);
                        const credit = group.rows.reduce((sum, row) => sum + parseMoney(row.credit), 0);
                        return [
                          <tr key={group.type} className="bg-surface-2/50">
                            <Td colSpan={4} className="py-1.5">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-muted">
                                <span className={cn("size-1.5 rounded-full", meta.dot)} />
                                {meta.label}
                              </span>
                            </Td>
                          </tr>,
                          ...group.rows.map((row) => (
                            <Tr key={row.accountId}>
                              <Td className="whitespace-nowrap font-mono text-[11.5px] text-faint">{row.code}</Td>
                              <Td className={cn("text-[12.5px]", row.status === "ARCHIVED" && "text-muted")}>{row.name}</Td>
                              <Td numeric>{parseMoney(row.debit) === 0 ? <span className="text-faint">—</span> : formatMoney(row.debit, currency)}</Td>
                              <Td numeric>{parseMoney(row.credit) === 0 ? <span className="text-faint">—</span> : formatMoney(row.credit, currency)}</Td>
                            </Tr>
                          )),
                          <tr key={`${group.type}-total`} className="border-t border-line bg-surface-2/30">
                            <Td colSpan={2} className="py-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-faint">
                              {meta.label} subtotal
                            </Td>
                            <Td numeric className="text-[12px] font-medium">{formatMoney(debit, currency)}</Td>
                            <Td numeric className="text-[12px] font-medium">{formatMoney(credit, currency)}</Td>
                          </tr>,
                        ];
                      })}
                    </TBody>
                    <tfoot className="border-t-2 border-line bg-surface-2/70">
                      <tr>
                        <Td colSpan={2} className="py-2.5 text-[12px] font-semibold">Total</Td>
                        <Td numeric className="py-2.5 text-[13px] font-semibold">
                          {formatMoney(trialBalance.data?.totals.debit, currency)}
                        </Td>
                        <Td numeric className="py-2.5 text-[13px] font-semibold">
                          {formatMoney(trialBalance.data?.totals.credit, currency)}
                        </Td>
                      </tr>
                    </tfoot>
                  </Table>
                )}
              </Card>
            </>
          )}
        </>
      ) : (
        <>
          {generalLedger.error ? (
            <ErrorBlock message={errorMessage(generalLedger.error)} onRetry={() => generalLedger.mutate()} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard
                  label="Total debits"
                  value={formatMoney(generalLedger.data?.totals.debit, currency)}
                  icon={<TrendingUp className="size-4" />}
                  hint="Movements in range"
                />
                <StatCard
                  label="Total credits"
                  value={formatMoney(generalLedger.data?.totals.credit, currency)}
                  icon={<TrendingDown className="size-4" />}
                  hint="Movements in range"
                />
                <StatCard
                  label="Accounts with activity"
                  value={String(generalLedger.data?.accounts.length ?? 0)}
                  icon={<BookOpen className="size-4" />}
                  hint={`${formatDate(from)} – ${formatDate(to)}`}
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
                  <div>
                    <h2 className="text-[15px] font-semibold">General ledger</h2>
                    <p className="text-[12px] text-muted">
                      {formatDate(from, "long")} – {formatDate(to, "long")}
                    </p>
                  </div>
                  <p className="text-[11.5px] text-faint">Balances signed in each account&apos;s normal direction</p>
                </div>

                {generalLedger.isLoading && !generalLedger.data ? (
                  <div className="p-5"><Skeleton className="h-72 w-full" /></div>
                ) : glGroups.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen className="size-5" />}
                    title="No movements in this range"
                    description="Try a wider date range, or post a journal to see activity."
                  />
                ) : (
                  <Table>
                    <THead>
                      <tr>
                        <Th>Code</Th>
                        <Th>Account</Th>
                        <Th numeric>Opening</Th>
                        <Th numeric>Debit</Th>
                        <Th numeric>Credit</Th>
                        <Th numeric>Closing</Th>
                        <Th />
                      </tr>
                    </THead>
                    <TBody>
                      {glGroups.map((group) => {
                        const meta = TYPE_META[group.type as AccountType];
                        return [
                          <tr key={group.type} className="bg-surface-2/50">
                            <Td colSpan={7} className="py-1.5">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-muted">
                                <span className={cn("size-1.5 rounded-full", meta.dot)} />
                                {meta.label}
                              </span>
                            </Td>
                          </tr>,
                          ...group.rows.map((row) => (
                            <Tr
                              key={row.accountId}
                              className="cursor-pointer"
                              onClick={() => setLedgerAccount(row.accountId)}
                            >
                              <Td className="whitespace-nowrap font-mono text-[11.5px] text-faint">{row.code}</Td>
                              <Td className="text-[12.5px]">{row.name}</Td>
                              <Td numeric className="text-muted">{formatMoney(row.openingBalance, currency)}</Td>
                              <Td numeric>{formatMoney(row.debit, currency)}</Td>
                              <Td numeric>{formatMoney(row.credit, currency)}</Td>
                              <Td numeric className="font-medium">{formatMoney(row.closingBalance, currency)}</Td>
                              <Td className="text-faint">
                                <span className="inline-flex items-center gap-1 text-[11px]">
                                  {row.lineCount}
                                  <ChevronRight className="size-3" />
                                </span>
                              </Td>
                            </Tr>
                          )),
                        ];
                      })}
                    </TBody>
                    <tfoot className="border-t-2 border-line bg-surface-2/70">
                      <tr>
                        <Td colSpan={3} className="py-2.5 text-[12px] font-semibold">Total</Td>
                        <Td numeric className="py-2.5 text-[13px] font-semibold">{formatMoney(generalLedger.data?.totals.debit, currency)}</Td>
                        <Td numeric className="py-2.5 text-[13px] font-semibold">{formatMoney(generalLedger.data?.totals.credit, currency)}</Td>
                        <Td colSpan={2} />
                      </tr>
                    </tfoot>
                  </Table>
                )}
              </Card>
            </>
          )}
        </>
      )}

      <AccountLedgerModal
        accountId={ledgerAccount}
        from={tab === "trial-balance" ? yearStart : from}
        to={tab === "trial-balance" ? asOf : to}
        onClose={() => setLedgerAccount(null)}
      />
    </div>
  );
}
