"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeftRight, Landmark } from "lucide-react";
import { ProjectSelect } from "@/components/finance/project-select";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, inputClass as sharedInputClass, controlClass as sharedControlClass } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { transactionsApi } from "@/lib/api/endpoints";
import type { FinancialAccount, LedgerAccount, Transaction, TransactionType } from "@/lib/api/types";
import { formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SearchSelect } from "@/components/ui/search-select";

const TYPES: Array<{ value: TransactionType; label: string; hint: string }> = [
  { value: "INCOME", label: "Money in", hint: "Income" },
  { value: "EXPENSE", label: "Money out", hint: "Expense" },
  { value: "TRANSFER", label: "Transfer", hint: "Between accounts" },
];

/**
 * Records a transaction, edits a draft (`transaction` is a draft) or corrects a posted one
 * (`transaction` is posted: the original is voided and the corrected copy posted, together).
 */
export function TransactionModal({
  open,
  onClose,
  onSaved,
  transaction = null,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (saved: Transaction) => void;
  transaction?: Transaction | null;
}) {
  const mode = !transaction ? "create" : transaction.status === "DRAFT" ? "edit" : "correct";
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const [type, setType] = useState<TransactionType>(transaction?.type ?? "EXPENSE");
  const [amount, setAmount] = useState(transaction?.amount ?? "");
  const [date, setDate] = useState(transaction?.transactionDate ?? todayIso());
  const [description, setDescription] = useState(transaction?.description ?? "");
  const [reference, setReference] = useState(transaction?.reference ?? "");
  const [counterparty, setCounterparty] = useState(transaction?.counterparty ?? "");
  const [accountId, setAccountId] = useState(transaction?.financialAccount.id ?? "");
  const [categoryId, setCategoryId] = useState(transaction?.categoryAccount?.id ?? "");
  const [toAccountId, setToAccountId] = useState(transaction?.toFinancialAccount?.id ?? "");
  const [projectId, setProjectId] = useState(transaction?.project?.id ?? "");
  const [postNow, setPostNow] = useState(true);
  const [reason, setReason] = useState("");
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
    setReason("");
    setPostNow(transaction ? false : can("transactions.post"));
  }, [open, can, transaction]);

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
    } else if (ledger.data && !categories.some((category) => category.id === categoryId)) {
      setCategoryId(categories[0]?.id ?? "");
    }
  }, [type, categories, categoryId, financial, accountId, toAccountId, ledger.data]);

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
    if (mode === "correct" && !reason.trim()) {
      setError("Say what was wrong, so the history explains the correction.");
      return;
    }
    setSaving(true);
    try {
      const fields = {
        type,
        transactionDate: date,
        description: description.trim(),
        reference: reference.trim() || null,
        counterparty: counterparty.trim() || null,
        amount,
        financialAccountId: accountId,
        categoryAccountId: type === "TRANSFER" ? undefined : categoryId,
        toFinancialAccountId: type === "TRANSFER" ? toAccountId : undefined,
        projectId: type === "TRANSFER" || !projectId ? undefined : projectId,
      };
      const saved =
        mode === "correct"
          ? await transactionsApi.correct(organisation.id, entity.id, transaction!.id, { ...fields, reason: reason.trim() })
          : mode === "edit"
            ? await transactionsApi.update(organisation.id, entity.id, transaction!.id, { ...fields, post: postNow })
            : await transactionsApi.create(organisation.id, entity.id, { ...fields, post: postNow });
      toast.success(
        mode === "correct" ? "Transaction corrected" : postNow ? "Transaction posted" : mode === "edit" ? "Draft updated" : "Draft saved",
        description.trim(),
      );
      reset();
      onSaved?.(saved);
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
      title={mode === "correct" ? "Correct this transaction" : mode === "edit" ? "Edit draft" : "Record a transaction"}
      description={
        mode === "correct"
          ? "Posted entries are never changed. Saving voids the original (reversing its journal) and posts this corrected copy."
          : "Money in, money out, or a transfer between your accounts."
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button form="transaction-form" type="submit" variant="primary" loading={saving}>
            {mode === "correct"
              ? "Void and post correction"
              : postNow && postPermission
                ? "Post entry"
                : mode === "edit"
                  ? "Save changes"
                  : "Save draft"}
          </Button>
        </>
      }
    >
      <form id="transaction-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-line bg-surface-2 p-1">
          {TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setType(item.value)}
              className={cn(
                "rounded-lg px-2 py-2 text-center text-[12.5px] transition-colors",
                type === item.value
                  ? "bg-surface font-medium text-foreground shadow-[0_1px_2px_rgba(13,21,38,0.08)] ring-1 ring-line"
                  : "text-muted hover:text-foreground",
              )}
            >
              <span className="block">{item.label}</span>
              <span className="block text-[10.5px] text-faint">{item.hint}</span>
            </button>
          ))}
        </div>

        {error ? (
          <div className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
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
                className={`${sharedControlClass} money pl-12 pr-3`}
              />
            </div>
          </Field>
          <Field label="Date" htmlFor="date" required>
            <input
              id="date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className={sharedInputClass}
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
            className={sharedInputClass}
          />
        </Field>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <SearchSelect
            label={type === "TRANSFER" ? "From account" : "Money account"}
            id="account"
            value={accountId}
            onChange={setAccountId}
            required
            placeholder="Choose an account"
            searchPlaceholder="Search accounts"
            options={financial.map((account) => ({
              value: account.id,
              label: account.name,
              hint: formatMoney(account.balance, currency),
            }))}
          />

          {type === "TRANSFER" ? (
            <SearchSelect
              label="To account"
              id="to-account"
              value={toAccountId}
              onChange={setToAccountId}
              required
              placeholder="Choose destination"
              searchPlaceholder="Search accounts"
              options={financial
                .filter((account) => account.id !== accountId)
                .map((account) => ({ value: account.id, label: account.name, hint: formatMoney(account.balance, currency) }))}
            />
          ) : (
            <SearchSelect
              label={type === "INCOME" ? "Income category" : "Expense category"}
              id="category"
              value={categoryId}
              onChange={setCategoryId}
              required
              placeholder="Choose a category"
              searchPlaceholder="Search by name or code"
              options={categories.map((account) => ({ value: account.id, label: `${account.code} · ${account.name}` }))}
            />
          )}
        </div>

        {type !== "TRANSFER" ? (
          <ProjectSelect open={open} value={projectId} onChange={setProjectId} />
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Counterparty" htmlFor="counterparty" hint="Optional">
            <input
              id="counterparty"
              value={counterparty}
              onChange={(event) => setCounterparty(event.target.value)}
              placeholder="Who is this with?"
              className={sharedInputClass}
            />
          </Field>
          <Field label="Reference" htmlFor="reference" hint="Optional">
            <input
              id="reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Receipt or cheque no."
              className={sharedInputClass}
            />
          </Field>
        </div>

        {mode === "correct" ? (
          <Field label="What was wrong?" htmlFor="correct-reason" required hint="Kept with the voided original">
            <input
              id="correct-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Typed 2,480 instead of 2,840"
              className={sharedInputClass}
            />
          </Field>
        ) : null}

        <div className="rounded-lg border border-line bg-surface-2/60 px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px] text-muted">
              {type === "TRANSFER" ? <ArrowLeftRight className="size-3.5" /> : <Landmark className="size-3.5" />}
              {type === "TRANSFER"
                ? `${selected?.name ?? "From"} → ${financial.find((a) => a.id === toAccountId)?.name ?? "To"}`
                : `Posted to ${selected?.name ?? "account"} and ${categories.find((a) => a.id === categoryId)?.name ?? "category"}`}
            </div>
            {mode === "correct" ? (
              <Badge tone="warning">Posts on save</Badge>
            ) : postPermission ? (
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
