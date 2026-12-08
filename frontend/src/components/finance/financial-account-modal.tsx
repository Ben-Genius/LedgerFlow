"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Select, Switch } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { financialAccountsApi } from "@/lib/api/endpoints";
import type { FinancialAccount, FinancialAccountKind } from "@/lib/api/types";
import { todayIso } from "@/lib/format";

export function FinancialAccountModal({
  open,
  onClose,
  onSaved,
  account,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  account?: FinancialAccount | null;
}) {
  const { organisation, entity, currency } = useOrg();
  const toast = useToast();
  const editing = Boolean(account);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FinancialAccountKind>("BANK");
  const [institution, setInstitution] = useState("");
  const [number, setNumber] = useState("");
  const [opening, setOpening] = useState("");
  const [openingDate, setOpeningDate] = useState(todayIso());
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (account) {
      setName(account.name);
      setKind(account.kind);
      setInstitution(account.institution ?? "");
      setNumber(account.accountNumber ?? "");
      setActive(account.status === "ACTIVE");
    } else {
      setName("");
      setKind("BANK");
      setInstitution("");
      setNumber("");
      setOpening("");
      setOpeningDate(todayIso());
      setActive(true);
    }
  }, [open, account]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity) return;
    setError(null);
    if (opening && !/^-?\d{1,15}(\.\d{1,2})?$/.test(opening)) {
      setError("Opening balance must look like 1250.00.");
      return;
    }
    setSaving(true);
    try {
      if (account) {
        await financialAccountsApi.update(organisation.id, entity.id, account.id, {
          name: name.trim(),
          institution: institution.trim() || null,
          accountNumber: number.trim() || null,
          status: active ? "ACTIVE" : "ARCHIVED",
        });
        toast.success("Account updated", name.trim());
      } else {
        await financialAccountsApi.create(organisation.id, entity.id, {
          name: name.trim(),
          kind,
          institution: institution.trim() || null,
          accountNumber: number.trim() || null,
          ...(opening
            ? { openingBalance: { amount: Number(opening) === 0 ? "0.01" : opening, date: openingDate } }
            : {}),
        });
        toast.success("Account added", name.trim());
      }
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the account."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? "Edit account" : "Add an account"}
      description={
        editing
          ? "Rename it, add details, or archive it when it is no longer used."
          : "A bank, mobile money or cash account. LedgerFlow creates its matching ledger account."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="financial-account-form" type="submit" variant="primary" loading={saving}>
            {editing ? "Save changes" : "Add account"}
          </Button>
        </>
      }
    >
      <form id="financial-account-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <Field label="Account name" htmlFor="fa-name" required>
          <input
            id="fa-name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ecobank current account"
            className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
          />
        </Field>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Select
            label="Kind"
            htmlFor="fa-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as FinancialAccountKind)}
            disabled={editing}
            hint={editing ? "The kind cannot change after creation." : undefined}
          >
            <option value="BANK">Bank</option>
            <option value="MOBILE_MONEY">Mobile money</option>
            <option value="CASH">Cash</option>
          </Select>
          <Field label="Institution" htmlFor="fa-institution" hint="Optional">
            <input
              id="fa-institution"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
              placeholder="Ecobank Ghana"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Account number" htmlFor="fa-number" hint="Optional">
            <input
              id="fa-number"
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              placeholder="0123456789"
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          {!editing ? (
            <Field label="Opening balance" htmlFor="fa-opening" hint={`In ${currency}. Optional.`}>
              <input
                id="fa-opening"
                inputMode="decimal"
                value={opening}
                onChange={(event) => setOpening(event.target.value.replace(/[^0-9.-]/g, ""))}
                placeholder="0.00"
                className="money h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
              />
            </Field>
          ) : (
            <div className="flex items-end pb-1.5">
              <Switch checked={active} onChange={setActive} label={active ? "Active" : "Archived"} />
            </div>
          )}
        </div>
        {!editing ? (
          <Field label="Opening date" htmlFor="fa-opening-date" hint="Posted as an opening balance journal.">
            <input
              id="fa-opening-date"
              type="date"
              value={openingDate}
              onChange={(event) => setOpeningDate(event.target.value)}
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none"
            />
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
