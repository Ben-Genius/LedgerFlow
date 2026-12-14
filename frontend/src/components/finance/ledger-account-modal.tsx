"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, inputClass as sharedInputClass, controlClass as sharedControlClass } from "@/components/ui/input";
import { Switch } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { accountsApi } from "@/lib/api/endpoints";
import type { AccountType, LedgerAccount, NormalBalance } from "@/lib/api/types";
import { SearchSelect } from "@/components/ui/search-select";

const TYPES: Array<{ value: AccountType; label: string; normal: NormalBalance }> = [
  { value: "ASSET", label: "Asset", normal: "DEBIT" },
  { value: "LIABILITY", label: "Liability", normal: "CREDIT" },
  { value: "EQUITY", label: "Equity", normal: "CREDIT" },
  { value: "REVENUE", label: "Revenue", normal: "CREDIT" },
  { value: "EXPENSE", label: "Expense", normal: "DEBIT" },
];

export function LedgerAccountModal({
  open,
  onClose,
  onSaved,
  account,
  accounts,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  account?: LedgerAccount | null;
  accounts: LedgerAccount[];
}) {
  const { organisation, entity } = useOrg();
  const toast = useToast();
  const editing = Boolean(account);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("ASSET");
  const [parentId, setParentId] = useState("");
  const [isHeader, setIsHeader] = useState(false);
  const [normalBalance, setNormalBalance] = useState<"" | NormalBalance>("");
  const [description, setDescription] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (account) {
      setCode(account.code);
      setName(account.name);
      setType(account.type);
      setParentId(account.parentId ?? "");
      setIsHeader(!account.isPostable);
      setNormalBalance(account.normalBalance);
      setDescription(account.description ?? "");
      setActive(account.status === "ACTIVE");
    } else {
      setCode("");
      setName("");
      setType("ASSET");
      setParentId("");
      setIsHeader(false);
      setNormalBalance("");
      setDescription("");
      setActive(true);
    }
  }, [open, account]);

  const parents = useMemo(
    () =>
      accounts.filter(
        (item) =>
          !item.isPostable &&
          item.status === "ACTIVE" &&
          item.id !== account?.id &&
          (!type || item.type === type),
      ),
    [accounts, account, type],
  );

  async function remove() {
    if (!organisation || !entity || !account) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await accountsApi.remove(organisation.id, entity.id, account.id);
      toast.success("Account deleted", `${account.code} · ${account.name}`);
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not delete the account."));
      setConfirmDelete(false);
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity) return;
    setError(null);
    setSaving(true);
    try {
      if (account) {
        await accountsApi.update(organisation.id, entity.id, account.id, {
          name: name.trim(),
          description: description.trim() || null,
          normalBalance: normalBalance || account.normalBalance,
          status: active ? "ACTIVE" : "ARCHIVED",
        });
        toast.success("Account updated", `${code} · ${name.trim()}`);
      } else {
        await accountsApi.create(organisation.id, entity.id, {
          code: code.trim(),
          name: name.trim(),
          description: description.trim() || null,
          type: parentId ? undefined : type,
          parentId: parentId || null,
          isHeader,
          normalBalance: normalBalance || undefined,
        });
        toast.success("Account created", `${code.trim()} · ${name.trim()}`);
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
      title={editing ? "Edit account" : "New ledger account"}
      description={
        editing
          ? "Change the name, description or archive the account. Codes are fixed once posted."
          : "Add a postable account or a header that groups other accounts."
      }
      footer={
        <>
          {account && !account.isSystem ? (
            <Button variant="danger" onClick={remove} disabled={saving} className="mr-auto">
              {confirmDelete ? "Click again to delete" : "Delete"}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="ledger-account-form" type="submit" variant="primary" loading={saving}>
            {editing ? "Save changes" : "Create account"}
          </Button>
        </>
      }
    >
      <form id="ledger-account-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-[110px_1fr]">
          <Field label="Code" htmlFor="la-code" required>
            <input
              id="la-code"
              required
              disabled={editing}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="6100"
              className={`${sharedControlClass} money px-3`}
            />
          </Field>
          <Field label="Name" htmlFor="la-name" required>
            <input
              id="la-name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Office supplies"
              className={sharedInputClass}
            />
          </Field>
        </div>

        {!editing ? (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Select
              label="Type"
              htmlFor="la-type"
              value={type}
              disabled={Boolean(parentId)}
              onChange={(event) => setType(event.target.value as AccountType)}
              hint={parentId ? "Inherited from the header." : undefined}
            >
              {TYPES.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </Select>
            <SearchSelect
              label="Under header"
              id="la-parent"
              value={parentId}
              onChange={setParentId}
              hint="Optional — groups this account."
              placeholder="Top level"
              searchPlaceholder="Search headers"
              options={[
                { value: "", label: "Top level" },
                ...parents.map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` })),
              ]}
            />
          </div>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Select label="Normal balance" htmlFor="la-normal" value={normalBalance} onChange={(event) => setNormalBalance(event.target.value as NormalBalance)}>
              <option value="">Default for type</option>
              <option value="DEBIT">Debit</option>
              <option value="CREDIT">Credit</option>
            </Select>
            <div className="flex items-end pb-1.5">
              <Switch checked={active} onChange={setActive} label={active ? "Active" : "Archived"} />
            </div>
          </div>
        )}

        {!editing ? (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Select label="Normal balance" htmlFor="la-normal-new" value={normalBalance} onChange={(event) => setNormalBalance(event.target.value as NormalBalance)} hint="Only for contra accounts.">
              <option value="">Default for type</option>
              <option value="DEBIT">Debit</option>
              <option value="CREDIT">Credit</option>
            </Select>
            <div className="flex items-end pb-1.5">
              <Checkbox
                checked={isHeader}
                onChange={(event) => setIsHeader(event.target.checked)}
                label="Header account"
                hint="Groups accounts; cannot be posted to."
              />
            </div>
          </div>
        ) : null}

        <Field label="Description" htmlFor="la-description" hint="Optional">
          <textarea
            id="la-description"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What belongs in this account?"
            className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
          />
        </Field>
      </form>
    </Modal>
  );
}
