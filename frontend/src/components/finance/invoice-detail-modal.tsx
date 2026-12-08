"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BanknoteArrowDown,
  CheckCircle2,
  FileText,
  Pencil,
  Trash2,
  XCircle,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/input";
import { Avatar, EmptyState, Skeleton } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { invoicesApi, type InvoiceDirection } from "@/lib/api/endpoints";
import type { InvoiceDetail } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { InvoiceStatusBadge } from "@/components/finance/status";
import { cn } from "@/lib/utils";

export function InvoiceDetailModal({
  direction,
  invoiceId,
  onClose,
  onChanged,
  onEdit,
  onPay,
  refreshToken = 0,
}: {
  direction: InvoiceDirection;
  invoiceId: string | null;
  onClose: () => void;
  onChanged?: () => void;
  onEdit: (invoice: InvoiceDetail) => void;
  onPay: (invoice: InvoiceDetail) => void;
  refreshToken?: number;
}) {
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const isInvoice = direction === "invoices";
  const noun = isInvoice ? "invoice" : "bill";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidDate, setVoidDate] = useState(todayIso());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [voidPaymentId, setVoidPaymentId] = useState<string | null>(null);

  const detail = useApi<InvoiceDetail>(
    invoiceId && entity?.id
      ? `/legal-entities/${entity.id}/${direction}/${invoiceId}`
      : null,
  );

  useEffect(() => {
    if (refreshToken) void detail.mutate();
    // Only re-read when the parent says something changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  useEffect(() => {
    setError(null);
    setVoidOpen(false);
    setVoidReason("");
    setConfirmDelete(false);
    setVoidPaymentId(null);
    if (detail.data) setVoidDate(detail.data.issueDate);
  }, [invoiceId, detail.data]);

  const invoice = detail.data ?? null;
  const canManage = can(isInvoice ? "receivables.manage" : "payables.manage");
  const canIssue = can(isInvoice ? "receivables.issue" : "payables.issue");
  const postedPayments = invoice?.payments.filter((payment) => payment.status === "POSTED") ?? [];
  const canVoid =
    invoice &&
    (invoice.status === "ISSUED" || (invoice.status === "PAID" && postedPayments.length === 0));

  async function refresh() {
    await detail.mutate();
    onChanged?.();
  }

  async function issue() {
    if (!organisation || !entity || !invoice) return;
    setBusy(true);
    setError(null);
    try {
      await invoicesApi.issue(organisation.id, entity.id, direction, invoice.id);
      toast.success(`${isInvoice ? "Invoice" : "Bill"} issued`, invoice.contact.name);
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught, `Could not issue the ${noun}.`));
    } finally {
      setBusy(false);
    }
  }

  async function voidInvoice() {
    if (!organisation || !entity || !invoice) return;
    if (voidReason.trim().length < 1) {
      setError("Say why it is being voided.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await invoicesApi.void(organisation.id, entity.id, direction, invoice.id, {
        reason: voidReason.trim(),
        date: voidDate || undefined,
      });
      toast.success(`${isInvoice ? "Invoice" : "Bill"} voided`, voidReason.trim());
      await refresh();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, `Could not void the ${noun}.`));
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (!organisation || !entity || !invoice) return;
    setBusy(true);
    setError(null);
    try {
      await invoicesApi.remove(organisation.id, entity.id, direction, invoice.id);
      toast.success(`Draft ${noun} deleted`, invoice.number ?? undefined);
      onChanged?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, `Could not delete the ${noun}.`));
    } finally {
      setBusy(false);
    }
  }

  async function voidPayment(paymentId: string) {
    if (!organisation || !entity || !invoice) return;
    setBusy(true);
    setError(null);
    try {
      await invoicesApi.voidPayment(organisation.id, entity.id, direction, invoice.id, paymentId);
      toast.success("Payment voided");
      setVoidPaymentId(null);
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught, "Could not void the payment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(invoiceId)}
      variant="drawer"
      onClose={onClose}
      title={invoice ? invoice.number ?? (isInvoice ? "Invoice" : "Bill") : isInvoice ? "Invoice" : "Bill"}
      description={
        invoice
          ? `${invoice.contact.name} · ${formatDate(invoice.issueDate, "long")}`
          : undefined
      }
      size="xl"
      footer={
        invoice ? (
          <>
            {canManage && invoice.status === "DRAFT" ? (
              <>
                <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-3.5" /> Delete
                </Button>
                <Button variant="secondary" onClick={() => onEdit(invoice)}>
                  <Pencil className="size-3.5" /> Edit draft
                </Button>
                {canIssue ? (
                  <Button variant="primary" loading={busy} onClick={issue}>
                    <CheckCircle2 className="size-3.5" /> Issue {noun}
                  </Button>
                ) : null}
              </>
            ) : null}
            {canIssue && invoice.status === "ISSUED" ? (
              <Button variant="primary" onClick={() => onPay(invoice)}>
                <BanknoteArrowDown className="size-3.5" />
                {isInvoice ? "Record payment" : "Record payment"}
              </Button>
            ) : null}
            {canIssue && canVoid ? (
              <Button variant="danger" onClick={() => setVoidOpen((open) => !open)}>
                <XCircle className="size-3.5" /> Void
              </Button>
            ) : null}
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </>
        ) : null
      }
    >
      {detail.isLoading && !invoice ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : detail.error ? (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          {errorMessage(detail.error)}
        </p>
      ) : invoice ? (
        <div className="space-y-4">
          {error ? (
            <p className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
            <div className="rounded-lg border border-line bg-surface-2/50 p-4">
              <div className="flex items-center gap-2.5">
                <Avatar name={invoice.contact.name} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium">{invoice.contact.name}</p>
                  <p className="text-[11.5px] text-faint">
                    {isInvoice ? "Customer" : "Supplier"}
                    {invoice.reference ? ` · Ref ${invoice.reference}` : ""}
                  </p>
                </div>
                <span className="ml-auto"><InvoiceStatusBadge status={invoice.status} overdueDays={invoice.overdueDays} /></span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
                <div><dt className="text-faint">Issued</dt><dd className="mt-0.5">{formatDate(invoice.issueDate)}</dd></div>
                <div><dt className="text-faint">Due</dt><dd className={cn("mt-0.5", invoice.overdueDays > 0 && invoice.status === "ISSUED" && "text-danger")}>{formatDate(invoice.dueDate)}</dd></div>
                <div><dt className="text-faint">Currency</dt><dd className="mt-0.5">{invoice.currency}</dd></div>
                <div><dt className="text-faint">Created</dt><dd className="mt-0.5">{formatDateTime(invoice.createdAt)}</dd></div>
              </dl>
              {invoice.notes ? (
                <p className="mt-3 rounded-lg bg-surface px-2.5 py-2 text-[12px] leading-5 text-muted ring-1 ring-inset ring-line">
                  {invoice.notes}
                </p>
              ) : null}
            </div>

            <div className="grid grid-rows-3 gap-2">
              <div className="flex items-center justify-between rounded-lg border border-line px-3.5 py-2.5">
                <span className="text-[11.5px] text-faint">Total</span>
                <span className="money text-[15px] font-semibold">{formatMoney(invoice.total, currency)}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-line px-3.5 py-2.5">
                <span className="text-[11.5px] text-faint">{isInvoice ? "Received" : "Paid"}</span>
                <span className="money text-[15px] font-medium text-success">{formatMoney(invoice.amountPaid, currency)}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary-soft/60 px-3.5 py-2.5">
                <span className="text-[11.5px] font-medium text-primary">Balance due</span>
                <span className="money text-[17px] font-semibold text-primary">{formatMoney(invoice.balanceDue, currency)}</span>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-line">
            <Table>
              <THead>
                <tr>
                  <Th>Description</Th>
                  <Th>Account</Th>
                  <Th numeric>Qty</Th>
                  <Th numeric>Unit price</Th>
                  <Th numeric>Amount</Th>
                </tr>
              </THead>
              <TBody>
                {invoice.lines.map((line) => (
                  <Tr key={line.id}>
                    <Td className="text-[12.5px]">{line.description}</Td>
                    <Td className="text-[11.5px] text-muted">
                      <span className="font-mono text-[10.5px] text-faint">{line.accountCode}</span>{" "}
                      {line.accountName}
                    </Td>
                    <Td numeric className="text-muted">{line.quantity}</Td>
                    <Td numeric className="text-muted">{formatMoney(line.unitPrice, currency)}</Td>
                    <Td numeric className="font-medium">{formatMoney(line.amount, currency)}</Td>
                  </Tr>
                ))}
              </TBody>
              <tfoot className="border-t border-line bg-surface-2/60">
                <tr>
                  <Td colSpan={4} className="text-right text-[12px] font-medium">Total</Td>
                  <Td numeric className="text-[13px] font-semibold">{formatMoney(invoice.total, currency)}</Td>
                </tr>
              </tfoot>
            </Table>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[12px] font-medium uppercase tracking-[0.07em] text-faint">
                Payments
              </h3>
              {invoice.status === "PAID" ? <Badge tone="success" dot>Paid in full</Badge> : null}
            </div>
            {invoice.payments.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[12.5px] text-muted">
                No payments recorded yet.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-line">
                <Table>
                  <THead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Account</Th>
                      <Th>Reference</Th>
                      <Th numeric>Amount</Th>
                      <Th>Status</Th>
                      <Th />
                    </tr>
                  </THead>
                  <TBody>
                    {invoice.payments.map((payment) => (
                      <Tr key={payment.id}>
                        <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(payment.paymentDate)}</Td>
                        <Td className="text-[12px]">{payment.financialAccount.name}</Td>
                        <Td className="text-[11.5px] text-muted">{payment.reference || "—"}</Td>
                        <Td numeric className="font-medium">{formatMoney(payment.amount, currency)}</Td>
                        <Td>
                          {payment.status === "VOIDED" ? (
                            <Badge tone="neutral">Voided</Badge>
                          ) : (
                            <Badge tone="success" dot>Posted</Badge>
                          )}
                        </Td>
                        <Td>
                          {canIssue && payment.status === "POSTED" ? (
                            voidPaymentId === payment.id ? (
                              <div className="flex items-center gap-1.5">
                                <Button size="sm" variant="danger" loading={busy} onClick={() => void voidPayment(payment.id)}>
                                  Confirm
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setVoidPaymentId(null)}>
                                  Keep
                                </Button>
                              </div>
                            ) : (
                              <button
                                className="text-[11.5px] font-medium text-danger hover:underline"
                                onClick={() => setVoidPaymentId(payment.id)}
                              >
                                Void
                              </button>
                            )
                          ) : null}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </div>

          {voidOpen ? (
            <div className="space-y-3 rounded-lg border border-danger/25 bg-danger-soft/40 p-3.5">
              <p className="flex items-center gap-2 text-[12.5px] font-medium text-danger">
                <AlertTriangle className="size-3.5" /> Void this {noun}? A reversing journal keeps the trail.
              </p>
              <Field label="Reason" htmlFor="void-invoice-reason" required>
                <input
                  id="void-invoice-reason"
                  value={voidReason}
                  onChange={(event) => setVoidReason(event.target.value)}
                  placeholder={isInvoice ? "Wrong customer, duplicate…" : "Duplicate bill, wrong supplier…"}
                  className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Field label="Reversal date" htmlFor="void-invoice-date">
                  <input
                    id="void-invoice-date"
                    type="date"
                    value={voidDate}
                    onChange={(event) => setVoidDate(event.target.value)}
                    className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
                  />
                </Field>
                <div className="flex items-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setVoidOpen(false)}>Cancel</Button>
                  <Button size="sm" variant="danger" loading={busy} onClick={voidInvoice}>Void {noun}</Button>
                </div>
              </div>
            </div>
          ) : null}

          {confirmDelete ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/25 bg-danger-soft/40 px-3.5 py-3">
              <p className="text-[12.5px] text-danger">Delete this draft? This cannot be undone.</p>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                <Button size="sm" variant="danger" loading={busy} onClick={deleteDraft}>Delete draft</Button>
              </div>
            </div>
          ) : null}

          {invoice.journal ? (
            <p className="text-[11.5px] text-faint">
              Posted to journal <span className="font-mono">#{invoice.journal.number ?? "—"}</span>
              {invoice.voidJournal ? (
                <> · reversed by <span className="font-mono">#{invoice.voidJournal.number ?? "—"}</span></>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : (
        <EmptyState icon={<FileText className="size-5" />} title={`${isInvoice ? "Invoice" : "Bill"} not found`} />
      )}
    </Modal>
  );
}
