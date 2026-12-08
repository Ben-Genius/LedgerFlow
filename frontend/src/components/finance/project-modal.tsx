"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage, useApi } from "@/lib/hooks/use-api";
import { projectsApi } from "@/lib/api/endpoints";
import type { Contact, Project } from "@/lib/api/types";
import { SearchSelect } from "@/components/ui/search-select";

const MONEY = /^\d{1,15}(\.\d{1,2})?$/;

export function ProjectModal({
  open,
  onClose,
  onSaved,
  project,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  project?: Project | null;
}) {
  const { organisation, entity } = useOrg();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [contactId, setContactId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [contractValue, setContractValue] = useState("");
  const [budgetCost, setBudgetCost] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contacts = useApi<Contact[]>(
    open && entity ? `/legal-entities/${entity.id}/contacts?role=customer` : null,
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCode(project?.code ?? "");
    setName(project?.name ?? "");
    setDescription(project?.description ?? "");
    setContactId(project?.contact?.id ?? "");
    setStartDate(project?.startDate?.slice(0, 10) ?? "");
    setEndDate(project?.endDate?.slice(0, 10) ?? "");
    setContractValue(project?.contractValue ?? "");
    setBudgetCost(project?.budgetCost ?? "");
  }, [open, project]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!organisation || !entity) return;
    setError(null);
    if ((contractValue && !MONEY.test(contractValue)) || (budgetCost && !MONEY.test(budgetCost))) {
      setError("Amounts must look like 25000.00.");
      return;
    }
    const input = {
      code: code.trim(),
      name: name.trim(),
      description: description.trim() || null,
      contactId: contactId || null,
      startDate: startDate || null,
      endDate: endDate || null,
      contractValue: contractValue || null,
      budgetCost: budgetCost || null,
    };
    setSaving(true);
    try {
      if (project) {
        await projectsApi.update(organisation.id, entity.id, project.id, input);
        toast.success("Project updated", input.name);
      } else {
        await projectsApi.create(organisation.id, entity.id, input);
        toast.success("Project created", input.name);
      }
      onSaved?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the project."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      description="Tag transactions and invoice lines to a project to see its profit."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button form="project-form" type="submit" variant="primary" loading={saving}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-3.5">
        {error ? (
          <div className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</div>
        ) : null}
        <div className="grid gap-3.5 sm:grid-cols-[1fr_2fr]">
          <Input label="Code" id="pj-code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="PRJ-001" />
          <Input label="Name" id="pj-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Office fit-out, Osu" />
        </div>
        <SearchSelect
          label="Customer"
          id="pj-contact"
          value={contactId}
          onChange={setContactId}
          hint="Optional"
          placeholder="No customer"
          searchPlaceholder="Search customers"
          options={[
            { value: "", label: "No customer" },
            ...(contacts.data ?? []).map((contact) => ({ value: contact.id, label: contact.name, hint: contact.email ?? undefined })),
          ]}
        />
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Input label="Start date" id="pj-start" hint="Optional" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <Input label="End date" id="pj-end" hint="Optional" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <Input label="Contract value" id="pj-contract" hint="Expected revenue" inputMode="decimal" value={contractValue} onChange={(e) => setContractValue(e.target.value)} placeholder="0.00" />
          <Input label="Cost budget" id="pj-budget" hint="Optional" inputMode="decimal" value={budgetCost} onChange={(e) => setBudgetCost(e.target.value)} placeholder="0.00" />
        </div>
        <Textarea label="Description" id="pj-desc" hint="Optional" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </form>
    </Modal>
  );
}
