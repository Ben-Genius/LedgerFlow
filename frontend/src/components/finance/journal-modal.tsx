"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { journalsApi } from "@/lib/api/endpoints";
import type { LedgerAccount } from "@/lib/api/types";
import { formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Line {
  key: number;
  accountId: string;
  description: string;
  debit: string;
  credit: string;
}

function emptyLine(key: number): Line {
  return { key, accountId: "", description: "", debit: "", credit: "" };
}

export function JournalModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const nextKey = useRef(3);
  const [lines, setLines] = useState<Line[]>([emptyLine(1), emptyLine(2)]);
  const [saving, setSaving] = useState<"draft" | "post" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ledger = useApi<LedgerAccount[]>(
    open && entityId ? `/legal-entities/${entityId}/accounts` : null,
  );
  const accounts = useMemo(
    () =>
      (ledger.data ?? []).filter(
        (account) => account.isPostable && account.status === "ACTIVE",
      ),
    [ledger.data],
  );

  useEffect(() => {
    if (!open) return;
    setDate(todayIso());
    setDescription("");
    setReference("");
    setLines([emptyLine(1), emptyLine(2)]);
    nextKey.current = 3;
    setError(null);
  }, [open]);

  const totals = useMemo(() => {
    const debit = lines.reduce((sum, line) => sum + (Number.parseFloat(line.debit) || 0), 0);
    const credit = lines.reduce((sum, line) => sum + (Number.parseFloat(line.credit) || 0), 0);
    return { debit, credit, difference: Math.round((debit - credit) * 100) / 100 };
  }, [lines]);

  const balanced = Math.abs(totals.difference) < 0.005 && totals.debit > 0;
  const filledLines = lines.filter(
    (line) => line.accountId && (Number.parseFloat(line.debit) > 0 || Number.parseFloat(line.credit) > 0),
  );

  const update = (key: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  function addLine() {
    setLines((current) => [...current, emptyLine(nextKey.current++)]);
  }

  function removeLine(key: number) {
    setLines((current) => (current.length <= 2 ? current : current.filter((line) => line.key !== key)));
  }

  async function submit(mode: "draft" | "post") {
    if (!organisation || !entity) return;
    setError(null);
    if (description.trim().length < 1) {
      setError("Describe what this journal records.");
      return;
    }
    if (filledLines.length < 2) {
      setError("A journal needs at least two lines with an account and an amount.");
      return;
    }
    for (const line of filledLines) {
      const debit = Number.parseFloat(line.debit) || 0;
      const credit = Number.parseFloat(line.credit) || 0;
      if ((debit > 0) === (credit > 0)) {
        setError("Each line needs either a debit or a credit above zero, not both.");
        return;
      }
    }
    if (!balanced) {
      setError(`Debits and credits differ by ${formatMoney(Math.abs(totals.difference), currency)}.`);
      return;
    }
    setSaving(mode);
    try {
      await journalsApi.create(organisation.id, entity.id, {
        entryDate: date,
        description: description.trim(),
        reference: reference.trim() || null,
        post: mode === "post",
        lines: filledLines.map((line) => ({
          accountId: line.accountId,
          description: line.description.trim() || null,
          debit: line.debit || undefined,
          credit: line.credit || undefined,
        })),
      });
      toast.success(mode === "post" ? "Journal posted" : "Draft journal saved", description.trim());
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the journal."));
    } finally {
      setSaving(null);
    }
  }

  function submitEvent(event: FormEvent) {
    event.preventDefault();
    void submit("draft");
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New journal"
      description="Double-entry by hand. Every line needs a debit or a credit."
      size="xl"
      footer={
        <>
          <div className="mr-auto flex items-center gap-3 text-[12px]">
            <span className="text-faint">Debits</span>
            <span className="money font-medium">{formatMoney(totals.debit, currency)}</span>
            <span className="text-faint">Credits</span>
            <span className="money font-medium">{formatMoney(totals.credit, currency)}</span>
            <Badge tone={balanced ? "success" : totals.difference === 0 ? "neutral" : "warning"} dot={balanced}>
              {balanced ? "Balanced" : `Out by ${formatMoney(Math.abs(totals.difference), currency)}`}
            </Badge>
          </div>
          <Button variant="ghost" onClick={onClose} disabled={Boolean(saving)}>Cancel</Button>
          <Button variant="secondary" loading={saving === "draft"} disabled={Boolean(saving)} onClick={() => void submit("draft")}>
            Save draft
          </Button>
          {can("journals.post") ? (
            <Button variant="primary" loading={saving === "post"} disabled={Boolean(saving)} onClick={() => void submit("post")}>
              Post journal
            </Button>
          ) : null}
        </>
      }
    >
      <form onSubmit={submitEvent} className="space-y-4">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-[150px_1fr_180px]">
          <Field label="Date" htmlFor="j-date" required>
            <input
              id="j-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          <Field label="Description" htmlFor="j-description" required>
            <input
              id="j-description"
              required
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Depreciation for November"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          <Field label="Reference" htmlFor="j-reference" hint="Optional">
            <input
              id="j-reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="JNL-001"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-line">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_110px_110px_36px] items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">
              <span>Account</span>
              <span>Line description</span>
              <span className="text-right">Debit</span>
              <span className="text-right">Credit</span>
              <span />
            </div>
            {lines.map((line, index) => (
              <div
                key={line.key}
                className={cn(
                  "grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_110px_110px_36px] items-center gap-2 px-3 py-2",
                  index > 0 && "border-t border-line/70",
                )}
              >
                <select
                  value={line.accountId}
                  onChange={(event) => update(line.key, { accountId: event.target.value })}
                  className="h-8.5 w-full rounded-[7px] border border-line bg-surface px-2 text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                >
                  <option value="">Choose account…</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.code} · {account.name}
                    </option>
                  ))}
                </select>
                <input
                  value={line.description}
                  onChange={(event) => update(line.key, { description: event.target.value })}
                  placeholder="Optional"
                  className="h-8.5 w-full rounded-[7px] border border-line bg-surface px-2 text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
                <input
                  inputMode="decimal"
                  value={line.debit}
                  onChange={(event) => update(line.key, { debit: event.target.value.replace(/[^0-9.]/g, ""), credit: "" })}
                  placeholder="0.00"
                  className="money h-8.5 w-full rounded-[7px] border border-line bg-surface px-2 text-right text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
                <input
                  inputMode="decimal"
                  value={line.credit}
                  onChange={(event) => update(line.key, { credit: event.target.value.replace(/[^0-9.]/g, ""), debit: "" })}
                  placeholder="0.00"
                  className="money h-8.5 w-full rounded-[7px] border border-line bg-surface px-2 text-right text-[12.5px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  disabled={lines.length <= 2}
                  aria-label="Remove line"
                  className="rounded-[6px] p-1.5 text-faint hover:bg-danger-soft hover:text-danger disabled:opacity-30"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <div className="border-t border-line px-3 py-2">
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[12px] font-medium text-primary transition-colors hover:bg-primary-soft"
              >
                <Plus className="size-3.5" />
                Add line
              </button>
            </div>
          </div>
        </div>

        {ledger.isLoading ? (
          <p className="flex items-center gap-2 text-[11.5px] text-faint"><Spinner className="size-3" /> Loading accounts…</p>
        ) : accounts.length === 0 ? (
          <p className="text-[11.5px] text-warning">No postable accounts yet. Add accounts in the chart of accounts first.</p>
        ) : null}

        <p className="text-[11.5px] leading-5 text-faint">
          Drafts can be edited later. Posting locks the journal into the ledger and cannot be undone — only reversed.
        </p>
      </form>
    </Modal>
  );
}
