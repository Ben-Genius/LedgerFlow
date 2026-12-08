"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { invoicesApi, type InvoiceDirection } from "@/lib/api/endpoints";
import type { FinancialAccount, InvoiceDetail } from "@/lib/api/types";
import { formatMoney, todayIso } from "@/lib/format";

export function PaymentModal({
  open,
  onClose,
  onSaved,
  direction,
  invoice,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  direction: InvoiceDirection;
  invoice: InvoiceDetail | null;
}) {
  const { organisation, entity, currency } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const isInvoice = direction === "invoices";
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accounts = useApi<FinancialAccount[]>(
    open && entityId ? `/legal-entities/${entityId}/financial-accounts` : null,
  );

  useEffect(() => {
    if (!open || !invoice) return;
    setError(null);
    setDate(todayIso());
    setAmount(invoice.balanceDue);
    setReference("");
    const first = (accounts.data ?? []).find((account) => account.status === "ACTIVE");
    if (first) setAccountId(first.id);
  }, [open, invoice, accounts.data]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity || !invoice) return;
    setError(null);
    if (!accountId) {
      setError("Choose the account the money moved through.");
      return;
    }
    if (!/^\d{1,15}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setError("Enter an amount above zero, such as 1250.00.");
      return;
    }
    if (Number(amount) > Number(invoice.balanceDue) + 0.001) {
      setError(`The balance due is ${formatMoney(invoice.balanceDue, currency)}.`);
      return;
    }
    setSaving(true);
    try {
      await invoicesApi.recordPayment(organisation.id, entity.id, direction, invoice.id, {
        financialAccountId: accountId,
        paymentDate: date,
        amount,
        reference: reference.trim() || null,
      });
      toast.success(
        isInvoice ? "Payment received" : "Payment made",
        `${formatMoney(amount, currency)} · ${invoice.contact.name}`,
      );
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not record the payment."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isInvoice ? "Record a payment" : "Record a payment made"}
      description={
        invoice
          ? `${invoice.contact.name} · balance due ${formatMoney(invoice.balanceDue, currency)}`
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="payment-form" type="submit" variant="primary" loading={saving}>
            {isInvoice ? "Receive payment" : "Record payment"}
          </Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Amount" htmlFor="pay-amount" required>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] font-medium text-faint">
                {currency}
              </span>
              <input
                id="pay-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))}
                className="money h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-12 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
              />
            </div>
          </Field>
          <Field label="Date" htmlFor="pay-date" required>
            <input
              id="pay-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>
        <Select
          label={isInvoice ? "Paid into" : "Paid from"}
          htmlFor="pay-account"
          value={accountId}
          onChange={(event) => setAccountId(event.target.value)}
          required
        >
          <option value="" disabled>Choose an account</option>
          {(accounts.data ?? [])
            .filter((account) => account.status === "ACTIVE")
            .map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {formatMoney(account.balance, currency)}
              </option>
            ))}
        </Select>
        <Field label="Reference" htmlFor="pay-reference" hint="Optional">
          <input
            id="pay-reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={isInvoice ? "Receipt or transfer reference" : "Cheque or transfer reference"}
            className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
          />
        </Field>
        <p className="text-[11.5px] leading-5 text-faint">
          {isInvoice
            ? "The payment posts to your bank or cash account and clears receivables."
            : "The payment posts from your bank or cash account and clears payables."}
        </p>
      </form>
    </Modal>
  );
}
