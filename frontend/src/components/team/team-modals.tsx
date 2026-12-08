"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/misc";
import { teamApi } from "@/lib/api/endpoints";
import type { InviteResult, TeamMember, TeamRole } from "@/lib/api/types";
import { errorMessage } from "@/lib/hooks/use-api";
import { CompanyAccess, RolePicker } from "./access-fields";
import { InviteLinkPanel } from "./invite-link";

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{message}</div>
  );
}

/** Invite form, then the one-time link to share. */
export function InviteModal({
  open,
  onClose,
  orgId,
  organisationName,
  roles,
  entities,
  onInvited,
  shownResult,
}: {
  open: boolean;
  onClose: () => void;
  orgId: string;
  organisationName: string;
  roles: TeamRole[];
  entities: { id: string; name: string }[];
  onInvited: () => void;
  /** Opens straight on the link step, e.g. after "New link" on a pending invite. */
  shownResult?: InviteResult | null;
}) {
  const defaultRole = roles.find((role) => role.key === "accountant" && role.assignable) ?? roles.find((role) => role.assignable);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleId, setRoleId] = useState("");
  const [access, setAccess] = useState({ allEntities: true, legalEntityIds: [] as string[] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InviteResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setFullName("");
    setRoleId(defaultRole?.id ?? "");
    setAccess({ allEntities: true, legalEntityIds: [] });
    setError(null);
    setBusy(false);
    setResult(shownResult ?? null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!roleId) return setError("Choose a role.");
    if (!access.allEntities && access.legalEntityIds.length === 0) return setError("Choose at least one company.");
    setBusy(true);
    try {
      const created = await teamApi.invite(orgId, {
        email: email.trim(),
        fullName: fullName.trim() || undefined,
        roleId,
        ...access,
      });
      setResult(created);
      onInvited();
    } catch (caught) {
      setError(errorMessage(caught, "Could not create the invite."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={result ? "Share the invite link" : "Invite someone"}
      description={
        result
          ? "Send it however you usually talk to them. They set a password and join straight away."
          : "They get a one-time link that adds them with the role you choose."
      }
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="invite-form" loading={busy}>
              Create invite link
            </Button>
          </>
        )
      }
    >
      {result ? (
        <InviteLinkPanel result={result} organisationName={organisationName} />
      ) : (
        <form id="invite-form" onSubmit={submit} className="space-y-4">
          <ErrorNote message={error} />
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Input
              label="Email"
              id="invite-email"
              type="email"
              required
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="kofi@company.com"
            />
            <Input
              label="Name"
              id="invite-name"
              hint="Optional · pre-fills their sign-up"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Kofi Mensah"
            />
          </div>
          <Field label="Role" required>
            <RolePicker roles={roles} value={roleId} onChange={setRoleId} />
          </Field>
          {entities.length > 1 ? (
            <Field label="Company access">
              <CompanyAccess
                entities={entities}
                allEntities={access.allEntities}
                selected={access.legalEntityIds}
                onChange={setAccess}
              />
            </Field>
          ) : null}
        </form>
      )}
    </Modal>
  );
}

/** Change one member's role and company access. */
export function MemberModal({
  member,
  onClose,
  orgId,
  roles,
  entities,
  onSaved,
}: {
  member: TeamMember | null;
  onClose: () => void;
  orgId: string;
  roles: TeamRole[];
  entities: { id: string; name: string }[];
  onSaved: () => void;
}) {
  const [roleId, setRoleId] = useState("");
  const [access, setAccess] = useState({ allEntities: true, legalEntityIds: [] as string[] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    setRoleId(member.role?.id ?? "");
    setAccess({ allEntities: member.allEntities, legalEntityIds: member.legalEntities.map((entity) => entity.id) });
    setError(null);
    setBusy(false);
  }, [member]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!member) return;
    setError(null);
    if (!access.allEntities && access.legalEntityIds.length === 0) return setError("Choose at least one company.");
    setBusy(true);
    try {
      await teamApi.updateMember(orgId, member.id, {
        roleId: roleId !== member.role?.id ? roleId : undefined,
        ...access,
      });
      onSaved();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the changes."));
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(member)}
      onClose={onClose}
      size="lg"
      title="Change role and access"
      description="Takes effect on their next click. Their past work stays credited to them."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="member-form" loading={busy}>
            Save changes
          </Button>
        </>
      }
    >
      {member ? (
        <form id="member-form" onSubmit={submit} className="space-y-4">
          <div className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2.5">
            <Avatar name={member.fullName} />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-medium">{member.fullName}</p>
              <p className="truncate text-[12px] text-muted">{member.email}</p>
            </div>
          </div>
          <ErrorNote message={error} />
          <Field label="Role">
            <RolePicker roles={roles} value={roleId} onChange={setRoleId} />
          </Field>
          {entities.length > 1 ? (
            <Field label="Company access">
              <CompanyAccess
                entities={entities}
                allEntities={access.allEntities}
                selected={access.legalEntityIds}
                onChange={setAccess}
              />
            </Field>
          ) : null}
        </form>
      ) : null}
    </Modal>
  );
}
