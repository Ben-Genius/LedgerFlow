"use client";

import { useState } from "react";
import { Download, History, Printer } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { useOrg } from "@/lib/providers/org-provider";
import { formatDate, formatMoney } from "@/lib/format";
import { JournalSourceBadge } from "@/components/finance/status";
import type { AccountLedger } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 30;

export function AccountLedgerModal({
  accountId,
  from,
  to,
  onClose,
}: {
  accountId: string | null;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const { entity, currency } = useOrg();
  const [page, setPage] = useState(1);

  const ledger = useApi<AccountLedger>(
    accountId && entity?.id
      ? `/legal-entities/${entity.id}/reports/general-ledger/${accountId}?from=${from}&to=${to}&page=${page}&pageSize=${PAGE_SIZE}`
      : null,
  );

  const data = ledger.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function exportCsv() {
    if (!data) return;
    const header = ["Date", "Journal", "Description", "Reference", "Source", "Debit", "Credit", "Balance"];
    const rows = data.lines.map((line) => [
      line.entryDate,
      line.number ?? "",
      line.description,
      line.reference ?? "",
      line.source,
      line.debit,
      line.credit,
      line.balance,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${data.account.code}-${data.account.name}.csv`.replace(/\s+/g, "-");
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Modal
      open={Boolean(accountId)}
      variant="drawer"
      onClose={onClose}
      title={data ? `${data.account.code} · ${data.account.name}` : "Account ledger"}
      description={data ? `${formatDate(data.from)} – ${formatDate(data.to)} · ${data.total} movements` : undefined}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={() => window.print()}>
            <Printer className="size-3.5" /> Print
          </Button>
          <Button variant="secondary" onClick={exportCsv} disabled={!data}>
            <Download className="size-3.5" /> Export CSV
          </Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </>
      }
    >
      {ledger.isLoading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : ledger.error ? (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          {errorMessage(ledger.error)}
        </p>
      ) : data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Opening balance", value: data.openingBalance, tone: "text-foreground" },
              { label: "Debits", value: data.totals.debit, tone: "text-foreground" },
              { label: "Credits", value: data.totals.credit, tone: "text-foreground" },
              { label: "Closing balance", value: data.closingBalance, tone: "text-primary" },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <p className="text-[10.5px] uppercase tracking-[0.06em] text-faint">{item.label}</p>
                <p className={cn("money mt-0.5 text-[15px] font-semibold", item.tone)}>
                  {formatMoney(item.value, currency)}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{data.account.type.charAt(0) + data.account.type.slice(1).toLowerCase()}</Badge>
            <Badge tone="neutral">
              Normal {data.account.normalBalance === "DEBIT" ? "debit" : "credit"}
            </Badge>
            {data.account.status === "ARCHIVED" ? <Badge tone="warning">Archived</Badge> : null}
          </div>

          <div className="overflow-hidden rounded-lg border border-line">
            <Table>
              <THead>
                <tr>
                  <Th>Date</Th>
                  <Th>Journal</Th>
                  <Th>Description</Th>
                  <Th>Source</Th>
                  <Th numeric>Debit</Th>
                  <Th numeric>Credit</Th>
                  <Th numeric>Balance</Th>
                </tr>
              </THead>
              <TBody>
                {data.lines.map((line) => (
                  <Tr key={line.lineId}>
                    <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(line.entryDate)}</Td>
                    <Td className="whitespace-nowrap font-mono text-[11px] text-faint">
                      {line.number ? `#${line.number}` : "—"}
                    </Td>
                    <Td>
                      <div className="max-w-[240px] truncate text-[12.5px]">{line.description}</div>
                      {line.journalDescription && line.journalDescription !== line.description ? (
                        <div className="max-w-[240px] truncate text-[11px] text-faint">{line.journalDescription}</div>
                      ) : null}
                    </Td>
                    <Td><JournalSourceBadge source={line.source} /></Td>
                    <Td numeric>{line.debit !== "0.00" ? formatMoney(line.debit, currency) : <span className="text-faint">—</span>}</Td>
                    <Td numeric>{line.credit !== "0.00" ? formatMoney(line.credit, currency) : <span className="text-faint">—</span>}</Td>
                    <Td numeric className="font-medium">{formatMoney(line.balance, currency)}</Td>
                  </Tr>
                ))}
                {data.lines.length === 0 ? (
                  <TableEmpty colSpan={7}>No movements in this range.</TableEmpty>
                ) : null}
              </TBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted">
            <span>
              {data.total === 0
                ? "No entries"
                : `${(data.page - 1) * data.pageSize + 1}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total}`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <span className="px-2 text-faint">Page {data.page} of {pages}</span>
              <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState icon={<History className="size-5" />} title="Nothing to show" />
      )}
    </Modal>
  );
}
