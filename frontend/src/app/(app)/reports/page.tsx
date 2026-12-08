"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FileSpreadsheet,
  FileText,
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
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, PageHeader, SearchInput, Skeleton, Tabs } from "@/components/ui/misc";
import { Table, TableWrap, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useToast } from "@/lib/providers/toast-provider";
import { exportReportPdf, pdfAmount, type PdfRow } from "@/lib/pdf";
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
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const toast = useToast();

  function toggleGroup(type: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }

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

  const needle = query.trim().toLowerCase();
  const matches = (row: { code: string; name: string }) =>
    !needle || row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle);
  const tbShown = tbGroups.reduce((sum, group) => sum + group.rows.filter(matches).length, 0);
  const tbTotal = tbGroups.reduce((sum, group) => sum + group.rows.length, 0);
  const glShown = glGroups.reduce((sum, group) => sum + group.rows.filter(matches).length, 0);
  const glTotal = glGroups.reduce((sum, group) => sum + group.rows.length, 0);
  const activeGroups = tab === "trial-balance" ? tbGroups : glGroups;
  const allCollapsed = activeGroups.length > 0 && activeGroups.every((group) => collapsed.has(group.type));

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

  async function runPdf(build: () => Parameters<typeof exportReportPdf>[0] | null) {
    const report = build();
    if (!report) return;
    setExporting(true);
    try {
      await exportReportPdf(report);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }

  function trialBalancePdf() {
    const data = trialBalance.data;
    if (!data) return null;
    const rows: PdfRow[] = [];
    for (const group of tbGroups) {
      const meta = TYPE_META[group.type as AccountType];
      rows.push({ kind: "section", label: meta.label });
      for (const row of group.rows) {
        rows.push({
          kind: "row",
          cells: [
            row.code,
            row.name,
            parseMoney(row.debit) === 0 ? { text: "—", muted: true } : pdfAmount(parseMoney(row.debit)),
            parseMoney(row.credit) === 0 ? { text: "—", muted: true } : pdfAmount(parseMoney(row.credit)),
          ],
        });
      }
      rows.push({
        kind: "subtotal",
        cells: [
          "",
          `${meta.label} subtotal`,
          pdfAmount(group.rows.reduce((sum, row) => sum + parseMoney(row.debit), 0)),
          pdfAmount(group.rows.reduce((sum, row) => sum + parseMoney(row.credit), 0)),
        ],
      });
    }
    return {
      filename: `trial-balance-${data.asOf}.pdf`,
      title: "Trial balance",
      company: entity?.name ?? "",
      period: `As of ${formatDate(data.asOf, "long")} · amounts in ${currency}`,
      summary: [
        ["Total debits", pdfAmount(parseMoney(data.totals.debit))],
        ["Total credits", pdfAmount(parseMoney(data.totals.credit))],
        ["Status", data.totals.balanced ? "Balanced" : "Out of balance"],
        ["Net profit", pdfAmount(revenue - expenses)],
      ] as [string, string][],
      columns: [
        { header: "Code", width: 70 },
        { header: "Account" },
        { header: `Debit (${currency})`, numeric: true, width: 110 },
        { header: `Credit (${currency})`, numeric: true, width: 110 },
      ],
      rows,
      foot: ["", "Total", pdfAmount(parseMoney(data.totals.debit)), pdfAmount(parseMoney(data.totals.credit))],
      note: includeZero ? "Includes zero balances" : "Zero balances hidden",
    };
  }

  function generalLedgerPdf() {
    const data = generalLedger.data;
    if (!data) return null;
    const rows: PdfRow[] = [];
    for (const group of glGroups) {
      rows.push({ kind: "section", label: TYPE_META[group.type as AccountType].label });
      for (const row of group.rows) {
        rows.push({
          kind: "row",
          cells: [
            row.code,
            row.name,
            { text: pdfAmount(parseMoney(row.openingBalance)), muted: true },
            pdfAmount(parseMoney(row.debit)),
            pdfAmount(parseMoney(row.credit)),
            { text: pdfAmount(parseMoney(row.closingBalance)), bold: true },
            String(row.lineCount),
          ],
        });
      }
    }
    return {
      filename: `general-ledger-${data.from}-${data.to}.pdf`,
      title: "General ledger",
      company: entity?.name ?? "",
      period: `${formatDate(data.from, "long")} – ${formatDate(data.to, "long")} · amounts in ${currency}`,
      summary: [
        ["Total debits", pdfAmount(parseMoney(data.totals.debit))],
        ["Total credits", pdfAmount(parseMoney(data.totals.credit))],
        ["Accounts with activity", String(data.accounts.length)],
      ] as [string, string][],
      columns: [
        { header: "Code", width: 70 },
        { header: "Account" },
        { header: `Opening (${currency})`, numeric: true, width: 105 },
        { header: `Debit (${currency})`, numeric: true, width: 105 },
        { header: `Credit (${currency})`, numeric: true, width: 105 },
        { header: `Closing (${currency})`, numeric: true, width: 105 },
        { header: "Lines", numeric: true, width: 45 },
      ],
      rows,
      foot: ["", "Total", "", pdfAmount(parseMoney(data.totals.debit)), pdfAmount(parseMoney(data.totals.credit)), "", ""],
      note: "Balances signed in each account's normal direction",
    };
  }

  /** Search and collapse controls shared by both reports, for charts with many accounts. */
  const reportTools = (shown: number, total: number) => (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Find account or code"
        className="min-w-0 flex-1 sm:w-60 sm:flex-none"
      />
      <Button
        variant="secondary"
        size="sm"
        className="h-10"
        onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(activeGroups.map((group) => group.type)))}
        aria-label={allCollapsed ? "Expand all sections" : "Collapse all sections"}
        title={allCollapsed ? "Expand all sections" : "Collapse all sections"}
      >
        {allCollapsed ? <ChevronsUpDown className="size-4" /> : <ChevronsDownUp className="size-4" />}
        <span className="hidden sm:inline">{allCollapsed ? "Expand" : "Collapse"}</span>
      </Button>
      {needle ? (
        <span className="w-full text-[12px] text-muted sm:w-auto">
          {shown} of {total} accounts
        </span>
      ) : null}
    </div>
  );

  const sectionRow = (type: string, colSpan: number, count: number, extra?: string) => {
    const meta = TYPE_META[type as AccountType];
    const open = !collapsed.has(type) || Boolean(needle);
    return (
      <tr key={type} className="bg-surface-2/60">
        <td colSpan={colSpan} className="p-0">
          <button
            type="button"
            onClick={() => toggleGroup(type)}
            aria-expanded={open}
            className="flex w-full items-center gap-2 px-4 py-2 text-left font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted hover:text-foreground sm:px-5"
          >
            <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
            <span className={cn("size-1.5 rounded-full", meta.dot)} />
            {meta.label}
            <span className="font-sans normal-case tracking-normal text-faint">· {count}</span>
            {extra ? <span className="ml-auto font-sans normal-case tracking-normal text-faint">{extra}</span> : null}
          </button>
        </td>
      </tr>
    );
  };

  const reportReady = tab === "trial-balance" ? Boolean(trialBalance.data) : Boolean(generalLedger.data);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description="Read the ledger the way an accountant does — balanced, signed and drillable."
        actions={
          <Menu
            trigger={
              <Button variant="secondary" disabled={!reportReady} loading={exporting}>
                <Download className="size-4" /> Export <ChevronDown className="size-3.5" />
              </Button>
            }
          >
            <MenuItem
              icon={<FileText className="size-3.5" />}
              onClick={() => void runPdf(tab === "trial-balance" ? trialBalancePdf : generalLedgerPdf)}
            >
              PDF document
            </MenuItem>
            <MenuItem
              icon={<FileSpreadsheet className="size-3.5" />}
              onClick={tab === "trial-balance" ? exportTrialBalance : exportGeneralLedger}
            >
              CSV spreadsheet
            </MenuItem>
          </Menu>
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
                className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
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
                className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
              />
              <span className="text-faint">to</span>
              <input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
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
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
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
                  valueTone={trialBalance.data?.totals.balanced ? "success" : "danger"}
                  hint={trialBalance.data?.totals.balanced ? "Balanced" : "Out of balance"}
                />
                <StatCard
                  label="Net profit (period)"
                  value={formatMoney(revenue - expenses, currency)}
                  icon={<Landmark className="size-4" />}
                  valueTone={revenue - expenses >= 0 ? "primary" : "danger"}
                  hint={`${formatMoney(revenue, currency)} revenue`}
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold">Trial balance</h2>
                      {trialBalance.data ? (
                        <Badge tone={trialBalance.data.totals.balanced ? "success" : "danger"} dot>
                          {trialBalance.data.totals.balanced ? "Balanced" : "Not balanced"}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-[12px] text-muted">As of {formatDate(asOf, "long")}</p>
                  </div>
                  {tbTotal > 0 ? reportTools(tbShown, tbTotal) : null}
                </div>

                {trialBalance.isLoading && !trialBalance.data ? (
                  <div className="p-5"><Skeleton className="h-72 w-full" /></div>
                ) : tbGroups.length === 0 ? (
                  <EmptyState
                    icon={<Scale className="size-5" />}
                    title="Nothing posted yet"
                    description="Once journals are posted, accounts with balances appear here."
                  />
                ) : needle && tbShown === 0 ? (
                  <EmptyState icon={<Scale className="size-5" />} title="No matching accounts" description={`Nothing matches “${query}”.`} />
                ) : (
                  <TableWrap scroll>
                    <Table className="sm:min-w-[520px]">
                      <THead sticky>
                        <tr>
                          <Th className="hidden sm:table-cell">Code</Th>
                          <Th>Account</Th>
                          <Th numeric>Debit</Th>
                          <Th numeric>Credit</Th>
                        </tr>
                      </THead>
                      <TBody>
                        {tbGroups.map((group) => {
                          const meta = TYPE_META[group.type as AccountType];
                          const rows = group.rows.filter(matches);
                          if (rows.length === 0) return null;
                          const debit = group.rows.reduce((sum, row) => sum + parseMoney(row.debit), 0);
                          const credit = group.rows.reduce((sum, row) => sum + parseMoney(row.credit), 0);
                          const open = !collapsed.has(group.type) || Boolean(needle);
                          return [
                            sectionRow(
                              group.type,
                              4,
                              group.rows.length,
                              open ? undefined : `Dr ${formatMoney(debit, currency)} · Cr ${formatMoney(credit, currency)}`,
                            ),
                            ...(open
                              ? rows.map((row) => (
                                  <Tr key={row.accountId}>
                                    <Td className="hidden whitespace-nowrap font-mono text-[11.5px] text-faint sm:table-cell">{row.code}</Td>
                                    <Td className={cn("text-[12.5px]", row.status === "ARCHIVED" && "text-muted")}>
                                      <span className="block font-mono text-[11px] text-faint sm:hidden">{row.code}</span>
                                      {row.name}
                                    </Td>
                                    <Td numeric className="whitespace-nowrap">{parseMoney(row.debit) === 0 ? <span className="text-faint">—</span> : formatMoney(row.debit, currency)}</Td>
                                    <Td numeric className="whitespace-nowrap">{parseMoney(row.credit) === 0 ? <span className="text-faint">—</span> : formatMoney(row.credit, currency)}</Td>
                                  </Tr>
                                ))
                              : []),
                            open ? (
                              <tr key={`${group.type}-total`} className="border-t border-line bg-surface-2/30">
                                <Td className="hidden sm:table-cell" />
                                <Td className="py-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-faint">
                                  {meta.label} subtotal
                                </Td>
                                <Td numeric className="whitespace-nowrap text-[12px] font-medium">{formatMoney(debit, currency)}</Td>
                                <Td numeric className="whitespace-nowrap text-[12px] font-medium">{formatMoney(credit, currency)}</Td>
                              </tr>
                            ) : null,
                          ];
                        })}
                      </TBody>
                      <tfoot className="sticky bottom-0 z-10 bg-surface-2 shadow-[inset_0_1px_0_var(--line-strong)]">
                        <tr>
                          <Td className="hidden sm:table-cell" />
                          <Td className="py-2.5 text-[12px] font-semibold">Total</Td>
                          <Td numeric className="whitespace-nowrap py-2.5 text-[13px] font-semibold">
                            {formatMoney(trialBalance.data?.totals.debit, currency)}
                          </Td>
                          <Td numeric className="whitespace-nowrap py-2.5 text-[13px] font-semibold">
                            {formatMoney(trialBalance.data?.totals.credit, currency)}
                          </Td>
                        </tr>
                      </tfoot>
                    </Table>
                  </TableWrap>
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
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                  className="col-span-2 sm:col-span-1"
                  value={String(generalLedger.data?.accounts.length ?? 0)}
                  icon={<BookOpen className="size-4" />}
                  hint={`${formatDate(from)} – ${formatDate(to)}`}
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold">General ledger</h2>
                    <p className="text-[12px] text-muted">
                      {formatDate(from, "long")} – {formatDate(to, "long")} · signed in each account&apos;s normal direction
                    </p>
                  </div>
                  {glTotal > 0 ? reportTools(glShown, glTotal) : null}
                </div>

                {generalLedger.isLoading && !generalLedger.data ? (
                  <div className="p-5"><Skeleton className="h-72 w-full" /></div>
                ) : glGroups.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen className="size-5" />}
                    title="No movements in this range"
                    description="Try a wider date range, or post a journal to see activity."
                  />
                ) : needle && glShown === 0 ? (
                  <EmptyState icon={<BookOpen className="size-5" />} title="No matching accounts" description={`Nothing matches “${query}”.`} />
                ) : (
                  <TableWrap scroll>
                    <Table className="sm:min-w-[560px]">
                      <THead sticky>
                        <tr>
                          <Th className="hidden sm:table-cell">Code</Th>
                          <Th>Account</Th>
                          <Th numeric className="hidden md:table-cell">Opening</Th>
                          <Th numeric className="hidden sm:table-cell">Debit</Th>
                          <Th numeric className="hidden sm:table-cell">Credit</Th>
                          <Th numeric>Closing</Th>
                          <Th className="hidden sm:table-cell"><span className="sr-only">Lines</span></Th>
                        </tr>
                      </THead>
                      <TBody>
                        {glGroups.map((group) => {
                          const rows = group.rows.filter(matches);
                          if (rows.length === 0) return null;
                          const open = !collapsed.has(group.type) || Boolean(needle);
                          return [
                            sectionRow(group.type, 7, group.rows.length),
                            ...(open
                              ? rows.map((row) => (
                                  <Tr
                                    key={row.accountId}
                                    className="cursor-pointer"
                                    onClick={() => setLedgerAccount(row.accountId)}
                                  >
                                    <Td className="hidden whitespace-nowrap font-mono text-[11.5px] text-faint sm:table-cell">{row.code}</Td>
                                    <Td className="text-[12.5px]">
                                      <span className="block font-mono text-[11px] text-faint sm:hidden">{row.code}</span>
                                      {row.name}
                                      <span className="mt-0.5 block font-mono text-[11px] text-faint sm:hidden">
                                        Dr {formatMoney(row.debit, currency)} · Cr {formatMoney(row.credit, currency)}
                                      </span>
                                    </Td>
                                    <Td numeric className="hidden whitespace-nowrap text-muted md:table-cell">{formatMoney(row.openingBalance, currency)}</Td>
                                    <Td numeric className="hidden whitespace-nowrap sm:table-cell">{formatMoney(row.debit, currency)}</Td>
                                    <Td numeric className="hidden whitespace-nowrap sm:table-cell">{formatMoney(row.credit, currency)}</Td>
                                    <Td numeric className="whitespace-nowrap font-medium">{formatMoney(row.closingBalance, currency)}</Td>
                                    <Td className="hidden text-faint sm:table-cell">
                                      <span className="inline-flex items-center gap-1 text-[11px]">
                                        {row.lineCount}
                                        <ChevronRight className="size-3" />
                                      </span>
                                    </Td>
                                  </Tr>
                                ))
                              : []),
                          ];
                        })}
                      </TBody>
                      <tfoot className="sticky bottom-0 z-10 bg-surface-2 shadow-[inset_0_1px_0_var(--line-strong)]">
                        <tr>
                          <Td className="hidden sm:table-cell" />
                          <Td className="py-2.5 text-[12px] font-semibold">Total</Td>
                          <Td className="hidden md:table-cell" />
                          <Td numeric className="hidden whitespace-nowrap py-2.5 text-[13px] font-semibold sm:table-cell">{formatMoney(generalLedger.data?.totals.debit, currency)}</Td>
                          <Td numeric className="hidden whitespace-nowrap py-2.5 text-[13px] font-semibold sm:table-cell">{formatMoney(generalLedger.data?.totals.credit, currency)}</Td>
                          <Td />
                          <Td className="hidden sm:table-cell" />
                        </tr>
                      </tfoot>
                    </Table>
                  </TableWrap>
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
