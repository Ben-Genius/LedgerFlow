"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { invoicesApi, type InvoiceDirection } from "@/lib/api/endpoints";
import type { Contact, FinancialAccount, InvoiceDetail, LedgerAccount } from "@/lib/api/types";
import { addDaysIso, formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Line {
  key: string | number;
  description: string;
  accountId: string;
  quantity: string;
  unitPrice: string;
}

function money(value: number): string {
  return Math.round(value * 100) / 100 + "";
}

export function InvoiceModal({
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
  invoice?: InvoiceDetail | null;
}) {
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const editing = Boolean(invoice);
  const noun = direction === "invoices" ? "invoice" : "bill";
  const contactRole = direction === "invoices" ? "customer" : "supplier";
  const managePermission = direction === "invoices" ? "receivables.manage" : "payables.manage";

  const [contactId, setContactId] = useState("");
  const [issueDate, setIssueDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(todayIso(), 30));
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [issue, setIssue] = useState(true);
  const [lines, setLines] = useState<Line[]>([
    { key: 1, description: "", accountId: "", quantity: "1", unitPrice: "" },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contacts = useApi<Contact[]>(
    open && entityId ? `/legal-entities/${entityId}/contacts?role=${contactRole}` : null,
  );
  const ledger = useApi<LedgerAccount[]>(
    open && entityId ? `/legal-entities/${entityId}/accounts` : null,
  );
  const financial = useApi<FinancialAccount[]>(
    open && entityId ? `/legal-entities/${entityId}/financial-accounts` : null,
  );

  const lineAccounts = useMemo(() => {
    const cashLedgers = new Set((financial.data ?? []).map((account) => account.ledgerAccountId));
    return (ledger.data ?? []).filter((account) => {
      if (!account.isPostable || account.status !== "ACTIVE" || cashLedgers.has(account.id)) return false;
      if (account.systemKey === "accounts_receivable" || account.systemKey === "accounts_payable") return false;
      if (direction === "invoices") return account.type === "REVENUE" || account.type === "ASSET";
      return account.type === "EXPENSE" || account.type === "ASSET";
    });
  }, [ledger.data, financial.data, direction]);

  const defaultAccountId = lineAccounts[0]?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (invoice) {
      setContactId(invoice.contact.id);
      setIssueDate(invoice.issueDate);
      setDueDate(invoice.dueDate);
      setReference(invoice.reference ?? "");
      setNotes(invoice.notes ?? "");
      setIssue(false);
      setLines(
        invoice.lines.map((line) => ({
          key: line.id,
          description: line.description,
          accountId: line.accountId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
        })),
      );
      setNextKey(invoice.lines.length + 1);
    } else {
      setContactId("");
      setIssueDate(todayIso());
      setDueDate(addDaysIso(todayIso(), 30));
      setReference("");
      setNotes("");
      setIssue(can(managePermission));
      setLines([{ key: 1, description: "", accountId: "", quantity: "1", unitPrice: "" }]);
      setNextKey(2);
    }
  }, [open, invoice, can, managePermission]);

  useEffect(() => {
    if (!open || editing) return;
    setLines((current) =>
      current.map((line) => (line.accountId ? line : { ...line, accountId: defaultAccountId })),
    );
  }, [open, editing, defaultAccountId]);

  const selectedContact = (contacts.data ?? []).find((contact) => contact.id === contactId);

  useEffect(() => {
    if (!open || editing || !selectedContact) return;
    setDueDate(addDaysIso(issueDate, selectedContact.paymentTermsDays));
  }, [open, editing, selectedContact, issueDate]);

  const totals = useMemo(() => {
    const subtotal = lines.reduce((sum, line) => {
      const quantity = Number.parseFloat(line.quantity) || 0;
      const price = Number.parseFloat(line.unitPrice) || 0;
      return sum + Math.round(quantity * price * 100) / 100;
    }, 0);
    return { subtotal };
  }, [lines]);

  const update = (key: string | number, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  function addLine() {
    setLines((current) => [
      ...current,
      { key: nextKey, description: "", accountId: defaultAccountId, quantity: "1", unitPrice: "" },
    ]);
    setNextKey((key) => key + 1);
  }

  function removeLine(key: string | number) {
    setLines((current) => (current.length <= 1 ? current : current.filter((line) => line.key !== key)));
  }

  async function submit() {
    if (!organisation || !entity) return;
    setError(null);
    if (!contactId) {
      setError(`Choose the ${contactRole} this ${noun} is for.`);
      return;
    }
    const clean = lines.filter((line) => line.description.trim() && line.accountId && Number.parseFloat(line.unitPrice) > 0);
    if (clean.length === 0) {
      setError("Add at least one line with a description, account and price above zero.");
      return;
    }
    if (dueDate < issueDate) {
      setError("The due date cannot be before the issue date.");
      return;
    }
    setSaving(true);
    try {
      const payloadLines = clean.map((line) => ({
        description: line.description.trim(),
        accountId: line.accountId,
        quantity: line.quantity || "1",
        unitPrice: money(Number.parseFloat(line.unitPrice) || 0),
      }));
      if (invoice) {
        await invoicesApi.update(organisation.id, entity.id, direction, invoice.id, {
          contactId,
          issueDate,
          dueDate,
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          lines: payloadLines,
        });
        toast.success(`${noun === "invoice" ? "Invoice" : "Bill"} updated`, invoice.number ?? undefined);
      } else {
        await invoicesApi.create(organisation.id, entity.id, direction, {
          contactId,
          issueDate,
          dueDate,
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          lines: payloadLines,
          issue: issue && can(managePermission),
        });
        toast.success(
          issue ? `${noun === "invoice" ? "Invoice" : "Bill"} issued` : `Draft ${noun} saved`,
          formatMoney(totals.subtotal, currency),
        );
      }
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, `Could not save the ${noun}.`));
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    "h-8.5 w-full rounded-[7px] border border-line bg-surface px-2 text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${noun} draft` : direction === "invoices" ? "New invoice" : "New bill"}
      description={
        editing
          ? "Draft lines and details can still change until it is issued."
          : direction === "invoices"
            ? "Bill a customer. Issuing posts to receivables and revenue."
            : "Record what a supplier billed you. Issuing posts to payables and expenses."
      }
      size="xl"
      footer={
        <>
          <div className="mr-auto flex items-center gap-2 text-[12px]">
            <span className="text-faint">Total</span>
            <span className="money text-[15px] font-semibold">{formatMoney(totals.subtotal, currency)}</span>
          </div>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            {editing ? "Save draft" : issue && can(managePermission) ? `Issue ${noun}` : `Save draft ${noun}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Select
            label={direction === "invoices" ? "Customer" : "Supplier"}
            htmlFor="inv-contact"
            value={contactId}
            onChange={(event) => setContactId(event.target.value)}
            required
            hint={(contacts.data ?? []).length === 0 ? `Add a ${contactRole} first.` : undefined}
          >
            <option value="" disabled>Choose a {contactRole}</option>
            {(contacts.data ?? []).map((contact) => (
              <option key={contact.id} value={contact.id}>{contact.name}</option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Issue date" htmlFor="inv-issue" required>
              <input
                id="inv-issue"
                type="date"
                value={issueDate}
                onChange={(event) => setIssueDate(event.target.value)}
                className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
              />
            </Field>
            <Field label="Due date" htmlFor="inv-due" required>
              <input
                id="inv-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
              />
            </Field>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Reference" htmlFor="inv-reference" hint="Optional">
            <input
              id="inv-reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder={direction === "invoices" ? "PO number or client ref" : "Supplier invoice no."}
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          <Field label="Notes" htmlFor="inv-notes" hint="Optional">
            <input
              id="inv-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Shown on the document"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-line">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_80px_120px_110px_36px] items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">
              <span>Description</span>
              <span>Account</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Unit price</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            {lines.map((line, index) => {
              const amount =
                Math.round((Number.parseFloat(line.quantity) || 0) * (Number.parseFloat(line.unitPrice) || 0) * 100) / 100;
              return (
                <div
                  key={line.key}
                  className={cn(
                    "grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_80px_120px_110px_36px] items-center gap-2 px-3 py-2",
                    index > 0 && "border-t border-line/70",
                  )}
                >
                  <input
                    value={line.description}
                    onChange={(event) => update(line.key, { description: event.target.value })}
                    placeholder={direction === "invoices" ? "Consulting — November" : "Office rent — November"}
                    className={inputClass}
                  />
                  <select
                    value={line.accountId}
                    onChange={(event) => update(line.key, { accountId: event.target.value })}
                    className={inputClass}
                  >
                    <option value="">Choose account…</option>
                    {lineAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                    ))}
                  </select>
                  <input
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(event) => update(line.key, { quantity: event.target.value.replace(/[^0-9.]/g, "") })}
                    placeholder="1"
                    className={cn(inputClass, "money text-right")}
                  />
                  <input
                    inputMode="decimal"
                    value={line.unitPrice}
                    onChange={(event) => update(line.key, { unitPrice: event.target.value.replace(/[^0-9.]/g, "") })}
                    placeholder="0.00"
                    className={cn(inputClass, "money text-right")}
                  />
                  <span className="money text-right text-[12.5px]">{formatMoney(amount, currency)}</span>
                  <button
                    type="button"
                    onClick={() => removeLine(line.key)}
                    disabled={lines.length <= 1}
                    aria-label="Remove line"
                    className="rounded-[6px] p-1.5 text-faint hover:bg-danger-soft hover:text-danger disabled:opacity-30"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })}
            <div className="flex items-center justify-between border-t border-line px-3 py-2">
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[12px] font-medium text-primary transition-colors hover:bg-primary-soft"
              >
                <Plus className="size-3.5" /> Add line
              </button>
              <div className="flex items-center gap-3 text-[12px]">
                <span className="text-faint">Subtotal</span>
                <span className="money text-[14px] font-semibold">{formatMoney(totals.subtotal, currency)}</span>
              </div>
            </div>
          </div>
        </div>

        {!editing && can(managePermission) ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface-2/60 px-3.5 py-2.5">
            <Checkbox
              checked={issue}
              onChange={(event) => setIssue(event.target.checked)}
              label={`Issue immediately`}
              hint="Posts to the ledger and assigns a number. Uncheck to save a draft."
            />
            {issue ? <Badge tone="info" dot>Will post to ledger</Badge> : <Badge tone="neutral">Draft only</Badge>}
          </div>
        ) : null}

        {ledger.isLoading || financial.isLoading ? (
          <p className="flex items-center gap-2 text-[11.5px] text-faint"><Spinner className="size-3" /> Loading accounts…</p>
        ) : lineAccounts.length === 0 ? (
          <p className="text-[11.5px] text-warning">
            No suitable {direction === "invoices" ? "revenue" : "expense"} accounts yet. Add them in the chart of accounts.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
