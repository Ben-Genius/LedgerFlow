"use client";

import { useState } from "react";
import { Lock, LockOpen, ShieldAlert } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { financialAccountsApi } from "@/lib/api/endpoints";
import type { FinancialAccount } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

/**
 * Shows an account's opening balance and, while it is unlocked, lets someone with
 * `accounts.opening_balance` change it or lock it for good. Mounted per account.
 */
export function OpeningBalanceModal({
  account,
  onClose,
  onSaved,
}: {
  account: FinancialAccount;
  onClose: () => void;
  onSaved: (account: FinancialAccount) => void;
}) {
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const opening = account.openingBalance;
  const canEdit = can("accounts.opening_balance") && !account.openingBalanceLocked;
  const [amount, setAmount] = useState(opening?.amount ?? "");
  const [date, setDate] = useState(opening?.date ?? todayIso());
  const [reason, setReason] = useState("");
  const [confirmLock, setConfirmLock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!organisation || !entity) return;
    const value = amount.trim() === "" ? "0" : amount.trim().replace(/,/g, "");
    if (!/^-?\d{1,15}(\.\d{1,2})?$/.test(value)) {
      setError("Enter an amount such as 1500.00, or -250.00 for an overdrawn account.");
      return;
    }
    if (!reason.trim()) {
      setError("Say why the opening balance is changing. It is kept in the journal and the audit log.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await financialAccountsApi.setOpeningBalance(organisation.id, entity.id, account.id, {
        amount: value,
        date,
        reason: reason.trim(),
      });
      toast.success("Opening balance updated", account.name);
      onSaved(saved);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not update the opening balance."));
    } finally {
      setBusy(false);
    }
  }

  async function lock() {
    if (!organisation || !entity) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await financialAccountsApi.lockOpeningBalance(organisation.id, entity.id, account.id);
      toast.success("Opening balance locked", account.name);
      onSaved(saved);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not lock the opening balance."));
      setConfirmLock(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Opening balance · ${account.name}`}
      description={
        account.openingBalanceLocked
          ? "Locked. This figure can no longer change."
          : "The balance the account held before you started recording in LedgerFlow."
      }
      footer={
        confirmLock ? (
          <>
            <Button variant="ghost" onClick={() => setConfirmLock(false)} disabled={busy}>Back</Button>
            <Button variant="danger" loading={busy} onClick={() => void lock()}>
              <Lock className="size-3.5" /> Lock for good
            </Button>
          </>
        ) : canEdit ? (
          <>
            <Button variant="ghost" className="mr-auto" onClick={() => setConfirmLock(true)} disabled={busy}>
              <Lock className="size-3.5" /> Lock…
            </Button>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>Save opening balance</Button>
          </>
        ) : (
          <Button variant="ghost" onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-4">
        {/* What is recorded now. */}
        <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.07em] text-faint">Current opening balance</p>
            <p className="money mt-0.5 text-[22px] font-semibold tracking-[-0.02em]">
              {formatMoney(opening?.amount ?? 0, currency)}
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              {opening
                ? `As at ${formatDate(opening.date)} · journal ${opening.journalNumber ?? "—"}`
                : "None recorded"}
            </p>
          </div>
          {account.openingBalanceLocked ? (
            <Badge tone="neutral"><Lock className="mr-1 size-3" />Locked</Badge>
          ) : (
            <Badge tone="warning"><LockOpen className="mr-1 size-3" />Open to change</Badge>
          )}
        </div>

        {account.openingBalanceLocked ? (
          <p className="text-[13px] text-muted">
            Locked by {account.openingBalanceLockedBy ?? "a former member"} on {formatDateTime(account.openingBalanceLockedAt)}.
            To correct it now, post a manual journal against Opening Balance Equity.
          </p>
        ) : null}

        {error ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}

        {confirmLock ? (
          <div className="flex gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-[13px]">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="space-y-1">
              <p className="font-medium text-foreground">Lock the opening balance of {account.name}?</p>
              <p className="text-muted">
                It stays at {formatMoney(opening?.amount ?? 0, currency)} and can never be changed or unlocked,
                by anyone. Lock it once the figure agrees with the bank, MoMo or cash count it came from.
              </p>
            </div>
          </div>
        ) : canEdit ? (
          <div className="space-y-3.5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Input
                label="New opening balance"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                hint="Negative if overdrawn. 0 removes it."
                required
              />
              <Input label="As at" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </div>
            <Textarea
              label="Reason for the change"
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Agreed to the bank confirmation letter dated …"
              hint="Kept on the journals and in the audit log."
              required
            />
            <p className="text-[12px] text-faint">
              The current opening journal is reversed and a new one posted, so both stay in the ledger.
            </p>
          </div>
        ) : !account.openingBalanceLocked ? (
          <p className="text-[13px] text-muted">Only an owner or administrator can change or lock opening balances.</p>
        ) : null}
      </div>
    </Modal>
  );
}
