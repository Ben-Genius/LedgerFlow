"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Select, Switch } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { entitiesApi } from "@/lib/api/endpoints";
import type { LegalEntity } from "@/lib/api/types";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function LegalEntityModal({
  open,
  onClose,
  onSaved,
  entity,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (entity: LegalEntity) => void;
  entity?: LegalEntity | null;
}) {
  const { organisation, organisation: org, currency } = useOrg();
  const toast = useToast();
  const editing = Boolean(entity);
  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [taxId, setTaxId] = useState("");
  const [countryCode, setCountryCode] = useState("GH");
  const [baseCurrency, setBaseCurrency] = useState("GHS");
  const [fiscalMonth, setFiscalMonth] = useState("1");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (entity) {
      setName(entity.name);
      setLegalName(entity.legalName ?? "");
      setRegistrationNumber(entity.registrationNumber ?? "");
      setTaxId(entity.taxId ?? "");
      setCountryCode(entity.countryCode);
      setBaseCurrency(entity.baseCurrency);
      setFiscalMonth(String(entity.fiscalYearStartMonth));
      setActive(entity.status === "ACTIVE");
    } else {
      setName("");
      setLegalName("");
      setRegistrationNumber("");
      setTaxId("");
      setCountryCode(org?.countryCode ?? "GH");
      setBaseCurrency(org?.baseCurrency ?? currency ?? "GHS");
      setFiscalMonth("1");
      setActive(true);
    }
  }, [open, entity, org, currency]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation) return;
    setError(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        legalName: legalName.trim() || null,
        registrationNumber: registrationNumber.trim() || null,
        taxId: taxId.trim() || null,
        countryCode: countryCode.trim().toUpperCase(),
        fiscalYearStartMonth: Number.parseInt(fiscalMonth, 10),
      };
      let saved: LegalEntity;
      if (entity) {
        saved = await entitiesApi.update(organisation.id, entity.id, {
          ...payload,
          status: active ? "ACTIVE" : "INACTIVE",
        });
        toast.success("Company updated", name.trim());
      } else {
        saved = await entitiesApi.create(organisation.id, {
          ...payload,
          baseCurrency: baseCurrency.trim().toUpperCase(),
        });
        toast.success("Company created", name.trim());
      }
      onSaved?.(saved);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the company."));
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    "h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? "Edit company" : "Add a company"}
      description={
        editing
          ? "Details used on invoices, reports and filings. The base currency cannot change."
          : "Each company keeps its own chart of accounts and ledger."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="entity-form" type="submit" variant="primary" loading={saving}>
            {editing ? "Save changes" : "Create company"}
          </Button>
        </>
      }
    >
      <form id="entity-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Trading name" htmlFor="entity-name" required>
            <input id="entity-name" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Mensah Trading Ltd" className={inputClass} />
          </Field>
          <Field label="Legal name" htmlFor="entity-legal-name" hint="Optional">
            <input id="entity-legal-name" value={legalName} onChange={(event) => setLegalName(event.target.value)} placeholder="Mensah Trading Limited" className={inputClass} />
          </Field>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Registration number" htmlFor="entity-registration" hint="Optional">
            <input id="entity-registration" value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} placeholder="CS-123456" className={inputClass} />
          </Field>
          <Field label="Tax ID" htmlFor="entity-tax" hint="Optional">
            <input id="entity-tax" value={taxId} onChange={(event) => setTaxId(event.target.value)} placeholder="TIN" className={inputClass} />
          </Field>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-3">
          <Field label="Country" htmlFor="entity-country" required>
            <input
              id="entity-country"
              required
              maxLength={2}
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value.toUpperCase())}
              placeholder="GH"
              className={`${inputClass} uppercase`}
            />
          </Field>
          <Field
            label="Base currency"
            htmlFor="entity-currency"
            required
            hint={editing ? "Fixed once created." : undefined}
          >
            <input
              id="entity-currency"
              required
              maxLength={3}
              disabled={editing}
              value={baseCurrency}
              onChange={(event) => setBaseCurrency(event.target.value.toUpperCase())}
              placeholder="GHS"
              className={`${inputClass} uppercase disabled:bg-surface-2 disabled:text-muted`}
            />
          </Field>
          <Select label="Fiscal year starts" htmlFor="entity-month" value={fiscalMonth} onChange={(event) => setFiscalMonth(event.target.value)}>
            {MONTHS.map((month, index) => (
              <option key={month} value={index + 1}>{month}</option>
            ))}
          </Select>
        </div>
        {editing ? (
          <div className="flex items-center justify-between rounded-[10px] border border-line bg-surface-2/60 px-3.5 py-2.5">
            <div>
              <p className="text-[12.5px] font-medium">{active ? "Active company" : "Inactive company"}</p>
              <p className="text-[11px] text-faint">Inactive companies stay in reports but accept no new work.</p>
            </div>
            <Switch checked={active} onChange={setActive} label={active ? "Active" : "Inactive"} />
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
