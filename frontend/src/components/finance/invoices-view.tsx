"use client";

import { useMemo, useState } from "react";
import { Clock, FileText, Plus, ReceiptText, RotateCcw, Wallet } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { query } from "@/lib/api/client";
import type { InvoiceDirection } from "@/lib/api/endpoints";
import type { InvoiceDetail, InvoiceSummary, Paged } from "@/lib/api/types";
import { formatDate, formatMoney, parseMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/input";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { InvoiceStatusBadge } from "@/components/finance/status";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { InvoiceModal } from "@/components/finance/invoice-modal";
import { InvoiceDetailModal } from "@/components/finance/invoice-detail-modal";
import { PaymentModal } from "@/components/finance/payment-modal";

const PAGE_SIZE = 25;

export function InvoicesView({ direction }: { direction: InvoiceDirection }) {
  const { entity, currency, can, ready } = useOrg();
  const entityId = entity?.id ?? null;
  const isInvoice = direction === "invoices";
  const noun = isInvoice ? "invoice" : "bill";
  const plural = isInvoice ? "Invoices" : "Bills";
  const managePermission = isInvoice ? "receivables.manage" : "payables.manage";
  const viewPermission = isInvoice ? "receivables.view" : "payables.view";

  const [newOpen, closeNew, setNewOpen] = useOpenFromQuery();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editing, setEditing] = useState<InvoiceDetail | null>(null);
  const [payTarget, setPayTarget] = useState<InvoiceDetail | null>(null);
  const [detailRefresh, setDetailRefresh] = useState(0);

  const path = entityId
    ? `/legal-entities/${entityId}/${direction}${query({
        status,
        overdue: overdue ? "true" : "",
        from,
        to,
        page,
        pageSize: PAGE_SIZE,
      })}`
    : null;
  const list = useApi<Paged<InvoiceSummary>>(entityId && can(viewPermission) ? path : null);

  const open = useApi<Paged<InvoiceSummary>>(
    entityId && can(viewPermission)
      ? `/legal-entities/${entityId}/${direction}?status=ISSUED&pageSize=200`
      : null,
  );
  const drafts = useApi<Paged<InvoiceSummary>>(
    entityId && can(viewPermission)
      ? `/legal-entities/${entityId}/${direction}?status=DRAFT&pageSize=1`
      : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data?.items ?? []).filter(
      (row) =>
        !needle ||
        row.contact.name.toLowerCase().includes(needle) ||
        (row.number ?? "").toLowerCase().includes(needle) ||
        (row.reference ?? "").toLowerCase().includes(needle),
    );
  }, [list.data, search]);

  const summary = useMemo(() => {
    const items = open.data?.items ?? [];
    return {
      outstanding: items.reduce((sum, row) => sum + parseMoney(row.balanceDue), 0),
      overdue: items.filter((row) => row.overdueDays > 0),
      openCount: items.length,
    };
  }, [open.data]);

  if (!ready) return <NoCompany />;

  if (!can(viewPermission)) {
    return (
      <div className="space-y-5">
        <PageHeader
          title={plural}
          description={isInvoice ? "Customer invoices and what they owe." : "Supplier bills and what you owe."}
        />
        <Card>
          <EmptyState
            icon={<FileText className="size-5" />}
            title={`${plural} are restricted`}
            description={`Your role cannot view ${plural.toLowerCase()}. Ask an owner or accountant for access.`}
          />
        </Card>
      </div>
    );
  }

  const canManage = can(managePermission);
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Boolean(status || overdue || from || to || search);

  function refresh() {
    void list.mutate();
    void open.mutate();
    void drafts.mutate();
  }

  function resetFilters() {
    setStatus("");
    setOverdue(false);
    setFrom("");
    setTo("");
    setSearch("");
    setPage(1);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={plural}
        description={
          isInvoice
            ? "Issue invoices, track what customers owe and record payments against them."
            : "Record supplier bills, track what you owe and settle them from your accounts."
        }
        actions={
          canManage ? (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus className="size-3.5" />
              New {noun}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Wallet className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Outstanding</p>
              <p className="money text-[18px] font-semibold">{formatMoney(summary.outstanding, currency)}</p>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-warning-soft text-warning">
              <Clock className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Overdue</p>
              <p className="money text-[18px] font-semibold">
                {formatMoney(summary.overdue.reduce((sum, row) => sum + parseMoney(row.balanceDue), 0), currency)}
              </p>
              <p className="text-[10.5px] text-faint">{summary.overdue.length} {summary.overdue.length === 1 ? noun : `${noun}s`}</p>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-info-soft text-info">
              <FileText className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Issued & drafts</p>
              <p className="money text-[18px] font-semibold">
                {summary.openCount} <span className="text-[12px] font-normal text-faint">· {drafts.data?.total ?? 0} draft</span>
              </p>
              <p className="text-[10.5px] text-faint">Issued, then drafts</p>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardBody className="space-y-3 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={`Search ${plural.toLowerCase()}, ${isInvoice ? "customer" : "supplier"} or reference`}
              className="min-w-56 flex-1 sm:max-w-xs"
            />
            <Select
              value={status}
              onChange={(event) => { setStatus(event.target.value); setPage(1); }}
              aria-label="Status"
              className="w-auto min-w-32"
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="ISSUED">Issued</option>
              <option value="PAID">Paid</option>
              <option value="VOIDED">Voided</option>
            </Select>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-line px-2.5 py-1.5 text-[12px] text-muted">
              <input
                type="checkbox"
                checked={overdue}
                onChange={(event) => { setOverdue(event.target.checked); setPage(1); }}
                className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
              />
              Overdue only
            </label>
            {filtered ? (
              <Button size="sm" variant="ghost" onClick={resetFilters}>
                <RotateCcw className="size-3.5" /> Reset
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="text-faint">Issued between</span>
            <input
              type="date"
              value={from}
              onChange={(event) => { setFrom(event.target.value); setPage(1); }}
              className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
            />
            <span className="text-faint">and</span>
            <input
              type="date"
              value={to}
              onChange={(event) => { setTo(event.target.value); setPage(1); }}
              className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
            />
          </div>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5">
            <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} />
          </div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>{isInvoice ? "Invoice" : "Bill"}</Th>
                <Th>{isInvoice ? "Customer" : "Supplier"}</Th>
                <Th>Dates</Th>
                <Th>Status</Th>
                <Th numeric>Total</Th>
                <Th numeric>Balance due</Th>
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 6 }).map((_, index) => (
                    <Tr key={index}><Td colSpan={6}><Skeleton className="h-5 w-full" /></Td></Tr>
                  ))
                : rows.map((row) => (
                    <Tr key={row.id} className="cursor-pointer" onClick={() => setDetailId(row.id)}>
                      <Td>
                        <div className="flex items-center gap-2">
                          <span className="flex size-7 items-center justify-center rounded-[7px] bg-surface-2 text-faint ring-1 ring-inset ring-line">
                            {isInvoice ? <FileText className="size-3.5" /> : <ReceiptText className="size-3.5" />}
                          </span>
                          <div>
                            <p className="font-mono text-[11.5px] font-medium">
                              {row.number ?? <span className="font-sans text-[11px] uppercase tracking-wide text-faint">Draft</span>}
                            </p>
                            {row.reference ? <p className="max-w-[140px] truncate text-[10.5px] text-faint">Ref {row.reference}</p> : null}
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <Avatar name={row.contact.name} size="sm" />
                          <span className="max-w-[160px] truncate text-[12.5px]">{row.contact.name}</span>
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-[11.5px] text-muted">
                        {formatDate(row.issueDate)}
                        <span className="mx-1 text-faint">→</span>
                        <span className={cn(row.overdueDays > 0 && row.status === "ISSUED" && "font-medium text-danger")}>
                          {formatDate(row.dueDate)}
                        </span>
                      </Td>
                      <Td><InvoiceStatusBadge status={row.status} overdueDays={row.overdueDays} /></Td>
                      <Td numeric className="text-muted">{formatMoney(row.total, currency)}</Td>
                      <Td numeric className={cn("font-medium", row.balanceDue !== "0.00" && row.status === "ISSUED" && row.overdueDays > 0 && "text-danger")}>
                        {formatMoney(row.balanceDue, currency)}
                      </Td>
                    </Tr>
                  ))}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>
                  {filtered ? `No ${plural.toLowerCase()} match these filters.` : `No ${plural.toLowerCase()} yet.`}
                </TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12px] text-muted">
          <span>{total === 0 ? "No results" : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}</span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="px-2 text-faint">Page {page} of {pages}</span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </Card>

      {!list.isLoading && total === 0 && !filtered && canManage ? (
        <Card>
          <EmptyState
            icon={isInvoice ? <FileText className="size-5" /> : <ReceiptText className="size-5" />}
            title={`No ${plural.toLowerCase()} yet`}
            description={
              isInvoice
                ? "Create your first invoice. Issuing posts to receivables and your revenue accounts."
                : "Record your first supplier bill. Issuing posts to payables and your expense accounts."
            }
            action={
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                <Plus className="size-3.5" /> New {noun}
              </Button>
            }
          />
        </Card>
      ) : null}

      <InvoiceModal
        open={newOpen}
        onClose={closeNew}
        direction={direction}
        onSaved={refresh}
      />
      <InvoiceModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        direction={direction}
        invoice={editing}
        onSaved={() => { setEditing(null); setDetailId(null); refresh(); }}
      />
      <InvoiceDetailModal
        direction={direction}
        invoiceId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={refresh}
        onEdit={(invoice) => { setDetailId(null); setEditing(invoice); }}
        onPay={(invoice) => setPayTarget(invoice)}
        refreshToken={detailRefresh}
      />
      <PaymentModal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        direction={direction}
        invoice={payTarget}
        onSaved={() => { setPayTarget(null); setDetailRefresh((token) => token + 1); refresh(); }}
      />
    </div>
  );
}
