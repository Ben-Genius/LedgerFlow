"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { contactsApi } from "@/lib/api/endpoints";
import type { Contact } from "@/lib/api/types";

export function ContactModal({
  open,
  onClose,
  onSaved,
  contact,
  role,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  contact?: Contact | null;
  role: "customer" | "supplier";
}) {
  const { organisation, entity } = useOrg();
  const toast = useToast();
  const editing = Boolean(contact);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [taxId, setTaxId] = useState("");
  const [address, setAddress] = useState("");
  const [terms, setTerms] = useState("30");
  const [isCustomer, setIsCustomer] = useState(role === "customer");
  const [isSupplier, setIsSupplier] = useState(role === "supplier");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (contact) {
      setName(contact.name);
      setEmail(contact.email ?? "");
      setPhone(contact.phone ?? "");
      setTaxId(contact.taxId ?? "");
      setAddress(contact.address ?? "");
      setTerms(String(contact.paymentTermsDays));
      setIsCustomer(contact.isCustomer);
      setIsSupplier(contact.isSupplier);
    } else {
      setName("");
      setEmail("");
      setPhone("");
      setTaxId("");
      setAddress("");
      setTerms("30");
      setIsCustomer(role === "customer");
      setIsSupplier(role === "supplier");
    }
  }, [open, contact, role]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity) return;
    setError(null);
    if (!isCustomer && !isSupplier) {
      setError(role === "customer" ? "A customer must be marked as a customer." : "A supplier must be marked as a supplier.");
      return;
    }
    const termsValue = Number.parseInt(terms, 10);
    if (!Number.isFinite(termsValue) || termsValue < 0 || termsValue > 365) {
      setError("Payment terms must be between 0 and 365 days.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        taxId: taxId.trim() || null,
        address: address.trim() || null,
        paymentTermsDays: termsValue,
        isCustomer,
        isSupplier,
      };
      if (contact) {
        await contactsApi.update(organisation.id, entity.id, contact.id, payload);
        toast.success("Contact updated", name.trim());
      } else {
        await contactsApi.create(organisation.id, entity.id, payload);
        toast.success(role === "customer" ? "Customer added" : "Supplier added", name.trim());
      }
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the contact."));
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
      title={editing ? "Edit contact" : role === "customer" ? "Add a customer" : "Add a supplier"}
      description="Details appear on invoices, bills and statements."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="contact-form" type="submit" variant="primary" loading={saving}>
            {editing ? "Save changes" : "Add contact"}
          </Button>
        </>
      }
    >
      <form id="contact-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-[9px] border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <Field label="Name" htmlFor="contact-name" required>
          <input
            id="contact-name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={role === "customer" ? "Kofi Boateng Ltd" : "Accra Supplies Ltd"}
            className={inputClass}
          />
        </Field>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Email" htmlFor="contact-email" hint="Optional">
            <input
              id="contact-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="accounts@company.com"
              className={inputClass}
            />
          </Field>
          <Field label="Phone" htmlFor="contact-phone" hint="Optional">
            <input
              id="contact-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+233 20 000 0000"
              className={inputClass}
            />
          </Field>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-[1fr_130px]">
          <Field label="Tax ID" htmlFor="contact-tax" hint="Optional">
            <input
              id="contact-tax"
              value={taxId}
              onChange={(event) => setTaxId(event.target.value)}
              placeholder="TIN"
              className={inputClass}
            />
          </Field>
          <Field label="Payment terms" htmlFor="contact-terms" hint="Days">
            <input
              id="contact-terms"
              inputMode="numeric"
              value={terms}
              onChange={(event) => setTerms(event.target.value.replace(/[^0-9]/g, ""))}
              placeholder="30"
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Address" htmlFor="contact-address" hint="Optional">
          <textarea
            id="contact-address"
            rows={2}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Street, city, region"
            className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
          />
        </Field>
        <div className="flex flex-wrap gap-4 rounded-[10px] border border-line bg-surface-2/60 px-3.5 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={isCustomer}
              onChange={(event) => setIsCustomer(event.target.checked)}
              className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
            />
            Customer
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={isSupplier}
              onChange={(event) => setIsSupplier(event.target.checked)}
              className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
            />
            Supplier
          </label>
        </div>
      </form>
    </Modal>
  );
}
