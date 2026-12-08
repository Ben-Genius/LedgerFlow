"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeftRight, Landmark } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { transactionsApi } from "@/lib/api/endpoints";
import type { FinancialAccount, LedgerAccount, TransactionType } from "@/lib/api/types";
import { formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

const TYPES: Array<{ value: TransactionType; label: string; hint: string }> = [
  { value: "INCOME", label: "Money in", hint: "Income" },
  { value: "EXPENSE", label: "Money out", hint: "Expense" },
  { value: "TRANSFER", label: "Transfer", hint: "Between accounts" },
];

export function TransactionModal({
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
  const [type, setType] = useState<TransactionType>("EXPENSE");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [postNow, setPostNow] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entityId = entity?.id ?? null;
  const accounts = useApi<FinancialAccount[]>(
    open && entityId ? `/legal-entities/${entityId}/financial-accounts` : null,
  );
  const ledger = useApi<LedgerAccount[]>(
    open && entityId && can("accounting.view") ? `/legal-entities/${entityId}/accounts` : null,
  );

  const financial = (accounts.data ?? []).filter((account) => account.status === "ACTIVE");
  const postable = useMemo(
    () =>
      (ledger.data ?? []).filter(
        (account) => account.status === "ACTIVE" && account.isPostable,
      ),
    [ledger.data],
  );
  const categories = useMemo(
    () =>
      postable.filter((account) =>
        type === "INCOME" ? account.type === "REVENUE" : account.type === "EXPENSE",
      ),
    [postable, type],
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPostNow(can("transactions.post"));
  }, [open, can]);

  useEffect(() => {
    if (!accountId && financial.length) setAccountId(financial[0].id);
  }, [financial, accountId]);

  useEffect(() => {
    if (type === "TRANSFER") {
      setCategoryId("");
      if (!toAccountId) {
        const other = financial.find((account) => account.id !== accountId);
        if (other) setToAccountId(other.id);
      }
    } else if (!categories.some((category) => category.id === categoryId)) {
      setCategoryId(categories[0]?.id ?? "");
    }
  }, [type, categories, categoryId, financial, accountId, toAccountId]);

  function reset() {
    setAmount("");
    setDescription("");
    setReference("");
    setCounterparty("");
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity) return;
    setError(null);
    if (!/^\d{1,15}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setError("Enter an amount above zero, such as 1250.00.");
      return;
    }
    if (!accountId) {
      setError("Choose the account the money moves through.");
      return;
    }
    if (type !== "TRANSFER" && !categoryId) {
      setError("Choose a category account for this entry.");
      return;
    }
    if (type === "TRANSFER" && (!toAccountId || toAccountId === accountId)) {
      setError("Choose two different accounts for a transfer.");
      return;
    }
    setSaving(true);
    try {
      await transactionsApi.create(organisation.id, entity.id, {
        type,
        transactionDate: date,
        description: description.trim(),
        reference: reference.trim() || null,
        counterparty: counterparty.trim() || null,
        amount,
        financialAccountId: accountId,
        categoryAccountId: type === "TRANSFER" ? undefined : categoryId,
        toFinancialAccountId: type === "TRANSFER" ? toAccountId : undefined,
        post: postNow,
      });
      toast.success(postNow ? "Transaction posted" : "Draft saved", description.trim());
      reset();
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the transaction."));
    } finally {
      setSaving(false);
    }
  }

  const selected = financial.find((account) => account.id === accountId);
  const postPermission = can("transactions.post");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a transaction"
      description="Money in, money out, or a transfer between your accounts."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button form="transaction-form" type="submit" variant="primary" loading={saving}>
            {postNow && postPermission ? "Post entry" : "Save draft"}
          </Button>
        </>
      }
    >
      <form id="transaction-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-3 gap-1.5 rounded-[12px] border border-line bg-surface-2 p-1">
          {TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setType(item.value)}
              className={cn(
                "rounded-[9px] px-2 py-2 text-center text-[12.5px] transition-colors",
                type === item.value
                  ? "bg-surface font-medium text-foreground shadow-[0_1px_2px_rgba(16,23,19,0.08)] ring-1 ring-line"
                  : "text-muted hover:text-foreground",
              )}
            >
              <span className="block">{item.label}</span>
              <span className="block text-[10.5px] text-faint">{item.hint}</span>
            </button>
          ))}
        </div>

        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
            {error}
          </div>
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Amount" htmlFor="amount" required>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] font-medium text-faint">
                {currency}
              </span>
              <input
                id="amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))}
                placeholder="0.00"
                className="money h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-12 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
              />
            </div>
          </Field>
          <Field label="Date" htmlFor="date" required>
            <input
              id="date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>

        <Field label="Description" htmlFor="description" required>
          <input
            id="description"
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={type === "INCOME" ? "Payment from customer" : type === "EXPENSE" ? "Office rent" : "Move to savings"}
            className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
          />
        </Field>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Select
            label={type === "TRANSFER" ? "From account" : "Money account"}
            htmlFor="account"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            required
          >
            <option value="" disabled>
              Choose an account
            </option>
            {financial.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {formatMoney(account.balance, currency)}
              </option>
            ))}
          </Select>

          {type === "TRANSFER" ? (
            <Select
              label="To account"
              htmlFor="to-account"
              value={toAccountId}
              onChange={(event) => setToAccountId(event.target.value)}
              required
            >
              <option value="" disabled>
                Choose destination
              </option>
              {financial
                .filter((account) => account.id !== accountId)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
            </Select>
          ) : (
            <Select
              label={type === "INCOME" ? "Income category" : "Expense category"}
              htmlFor="category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              required
            >
              <option value="" disabled>
                Choose a category
              </option>
              {categories.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.code} · {account.name}
                </option>
              ))}
            </Select>
          )}
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Counterparty" htmlFor="counterparty" hint="Optional">
            <input
              id="counterparty"
              value={counterparty}
              onChange={(event) => setCounterparty(event.target.value)}
              placeholder="Who is this with?"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          <Field label="Reference" htmlFor="reference" hint="Optional">
            <input
              id="reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Receipt or cheque no."
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>

        <div className="rounded-[10px] border border-line bg-surface-2/60 px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px] text-muted">
              {type === "TRANSFER" ? <ArrowLeftRight className="size-3.5" /> : <Landmark className="size-3.5" />}
              {type === "TRANSFER"
                ? `${selected?.name ?? "From"} → ${financial.find((a) => a.id === toAccountId)?.name ?? "To"}`
                : `Posted to ${selected?.name ?? "account"} and ${categories.find((a) => a.id === categoryId)?.name ?? "category"}`}
            </div>
            {postPermission ? (
              <Checkbox
                checked={postNow}
                onChange={(event) => setPostNow(event.target.checked)}
                label="Post immediately"
              />
            ) : (
              <Badge tone="warning">Will save as draft</Badge>
            )}
          </div>
          {accounts.isLoading || ledger.isLoading ? (
            <div className="mt-2 flex items-center gap-2 text-[11.5px] text-faint">
              <Spinner className="size-3" /> Loading accounts…
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
