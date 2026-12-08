"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Check, Copy, Crown, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2, UserRoundCog } from "lucide-react";
import { teamApi } from "@/lib/api/endpoints";
import type { TeamRole, TeamRolesResponse } from "@/lib/api/types";
import { errorMessage } from "@/lib/hooks/use-api";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Input } from "@/components/ui/input";
import { Menu, MenuItem, Skeleton } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { Table, TableWrap, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { ErrorNote } from "./team-modals";

type Editor = { mode: "create"; from?: TeamRole } | { mode: "edit"; role: TeamRole };

/** What each role can do: role cards, then a permission matrix grouped by area. */
export function RolesView({
  data,
  orgId,
  onChanged,
}: {
  data: TeamRolesResponse | undefined;
  orgId: string;
  onChanged: () => void;
}) {
  const { can } = useOrg();
  const toast = useToast();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState<TeamRole | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (!data) return <Skeleton className="h-96 w-full" />;
  const { roles, groups } = data;
  const canManageRoles = can("roles.manage");

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await teamApi.deleteRole(orgId, deleting.id);
      toast.success("Role deleted", deleting.name);
      setDeleting(null);
      onChanged();
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-medium">Roles</h2>
          <p className="text-[13px] text-muted">
            Built-in roles are fixed starting points.{" "}
            {canManageRoles ? "Duplicate one, or create your own, to grant exactly the access you want." : null}
          </p>
        </div>
        {canManageRoles ? (
          <Button variant="primary" onClick={() => setEditor({ mode: "create" })}>
            <Plus className="size-3.5" /> New role
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {roles.map((role) => {
          const canCopy = canManageRoles && role.assignable;
          return (
            <div key={role.id} className="flex flex-col rounded-[var(--radius-frame)] border border-line bg-surface-2 p-1">
              <div className="flex-1 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
                <div className="flex items-start justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
                    {role.key === "owner" ? (
                      <Crown className="size-3.5 shrink-0 text-accent" />
                    ) : role.isSystem ? (
                      <ShieldCheck className="size-3.5 shrink-0 text-primary" />
                    ) : (
                      <UserRoundCog className="size-3.5 shrink-0 text-primary" />
                    )}
                    <span className="truncate">{role.name}</span>
                  </p>
                  {canCopy || role.editable ? (
                    <Menu
                      trigger={
                        <button
                          className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
                          aria-label={`Actions for the ${role.name} role`}
                        >
                          <MoreHorizontal className="size-4" />
                        </button>
                      }
                    >
                      {role.editable ? (
                        <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => setEditor({ mode: "edit", role })}>
                          Edit role
                        </MenuItem>
                      ) : null}
                      {canCopy ? (
                        <MenuItem icon={<Copy className="size-3.5" />} onClick={() => setEditor({ mode: "create", from: role })}>
                          Duplicate
                        </MenuItem>
                      ) : null}
                      {role.editable ? (
                        <MenuItem
                          danger
                          icon={<Trash2 className="size-3.5" />}
                          onClick={() => {
                            setDeleteError(null);
                            setDeleting(role);
                          }}
                        >
                          Delete
                        </MenuItem>
                      ) : null}
                    </Menu>
                  ) : null}
                </div>
                <p className="mt-1 text-[12.5px] leading-[1.45] text-muted">{role.description || "No description"}</p>
              </div>
              <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-1.5 text-[12px] text-muted">
                <span>
                  {role.memberCount} member{role.memberCount === 1 ? "" : "s"}
                  {role.isSystem ? " · Built-in" : " · Custom"}
                </span>
                <span className="font-mono">{role.permissions.length} permissions</span>
              </div>
            </div>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <TableWrap scroll>
          <Table style={{ minWidth: 320 + roles.length * 110 }}>
            <THead sticky>
              <tr>
                <Th className="sticky left-0 z-10 bg-surface-2">Permission</Th>
                {roles.map((role) => (
                  <Th key={role.id} className="text-center">
                    {role.name}
                  </Th>
                ))}
              </tr>
            </THead>
            <TBody>
              {groups.map((group) => [
                <tr key={group.label} className="bg-surface-2/60">
                  <td
                    colSpan={roles.length + 1}
                    className="px-5 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted"
                  >
                    {group.label}
                  </td>
                </tr>,
                ...group.permissions.map((permission) => (
                  <Tr key={permission.key}>
                    <Td className="sticky left-0 bg-surface text-[13px]">{permission.description}</Td>
                    {roles.map((role) => (
                      <Td key={role.id} className="text-center">
                        {role.permissions.includes(permission.key) ? (
                          <Check className="mx-auto size-4 text-success" aria-label="Allowed" />
                        ) : (
                          <span className="text-faint" aria-label="Not allowed">
                            —
                          </span>
                        )}
                      </Td>
                    ))}
                  </Tr>
                )),
              ])}
            </TBody>
          </Table>
        </TableWrap>
      </Card>
      <p className="text-[12px] text-faint">
        Some permissions, such as approving transactions, belong to features still being built; they take effect when those
        features arrive.
      </p>

      {editor ? (
        <RoleEditor
          key={editor.mode === "edit" ? editor.role.id : `new-${editor.from?.id ?? ""}`}
          editor={editor}
          data={data}
          orgId={orgId}
          onClose={() => setEditor(null)}
          onSaved={(name, created) => {
            toast.success(created ? "Role created" : "Role updated", name);
            setEditor(null);
            onChanged();
          }}
        />
      ) : null}

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        size="sm"
        title={deleting ? `Delete the ${deleting.name} role?` : ""}
        description="Nobody holds it, so nothing changes for your team. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button variant="danger" loading={busy} onClick={confirmDelete}>
              Delete role
            </Button>
          </>
        }
      >
        {deleteError ? <ErrorNote message={deleteError} /> : <span className="sr-only">Confirm</span>}
      </Modal>
    </div>
  );
}

/** Everything the given permissions need, transitively, excluding the permissions themselves. */
function neededBy(selected: Set<string>, requires: Record<string, string[]>): Map<string, string> {
  const needed = new Map<string, string>();
  const visit = (key: string, root: string) => {
    for (const dependency of requires[key] ?? []) {
      if (needed.has(dependency) || dependency === root) continue;
      needed.set(dependency, root);
      visit(dependency, root);
    }
  };
  selected.forEach((key) => visit(key, key));
  return needed;
}

function RoleEditor({
  editor,
  data,
  orgId,
  onClose,
  onSaved,
}: {
  editor: Editor;
  data: TeamRolesResponse;
  orgId: string;
  onClose: () => void;
  onSaved: (name: string, created: boolean) => void;
}) {
  const { can } = useOrg();
  // Mounted per role (see key), so the form starts from it without an effect.
  const source = editor.mode === "edit" ? editor.role : editor.from;
  const [name, setName] = useState(editor.mode === "edit" ? editor.role.name : source ? `${source.name} (copy)` : "");
  const [description, setDescription] = useState(source?.description ?? "");
  // Saved roles hold their requirements too; keep only the top-level choices so the
  // requirements show as locked rather than as separate ticks.
  const [selected, setSelected] = useState<Set<string>>(() => {
    const saved = new Set(source?.permissions ?? []);
    const implied = neededBy(saved, data.requires);
    return new Set([...saved].filter((key) => !implied.has(key)));
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const descriptions = useMemo(
    () => new Map(data.groups.flatMap((group) => group.permissions.map((p) => [p.key, p.description] as const))),
    [data.groups],
  );
  // Explicit choices stay in `selected`; what they need is shown ticked and locked.
  const needed = useMemo(() => {
    const map = neededBy(selected, data.requires);
    selected.forEach((key) => map.delete(key));
    return map;
  }, [selected, data.requires]);
  const total = selected.size + needed.size;

  function toggle(key: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function toggleGroup(keys: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      keys.filter((key) => can(key)).forEach((key) => (on ? next.add(key) : next.delete(key)));
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (selected.size === 0) {
      setError("Choose at least one permission");
      return;
    }
    setBusy(true);
    setError(null);
    const input = { name: name.trim(), description: description.trim() || undefined, permissions: [...selected] };
    try {
      if (editor.mode === "edit") await teamApi.updateRole(orgId, editor.role.id, input);
      else await teamApi.createRole(orgId, input);
      onSaved(input.name, editor.mode === "create");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const editing = editor.mode === "edit";
  return (
    <Modal
      open
      onClose={onClose}
      variant="drawer"
      size="lg"
      title={editor.mode === "edit" ? `Edit ${editor.role.name}` : editor.from ? `Duplicate ${editor.from.name}` : "New role"}
      description={
        editor.mode === "edit" && editor.role.memberCount > 0
          ? `Changes apply to ${editor.role.memberCount} member${editor.role.memberCount === 1 ? "" : "s"} at once.`
          : "Tick what people with this role can do. Anything an action needs to work is added for you."
      }
      footer={
        <>
          <span className="mr-auto font-mono text-[12px] text-muted">{total} permissions</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="role-form" loading={busy}>
            {editing ? "Save role" : "Create role"}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} className="space-y-5">
        <ErrorNote message={error} />
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Input
            label="Role name"
            id="role-name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Sales clerk"
          />
          <Input
            label="Description"
            id="role-description"
            hint="Optional · shown when inviting"
            maxLength={300}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Prepares invoices for approval"
          />
        </div>

        {data.groups.map((group) => {
          const keys = group.permissions.map((p) => p.key);
          const grantable = keys.filter((key) => can(key));
          const onCount = keys.filter((key) => selected.has(key) || needed.has(key)).length;
          const allOn = grantable.length > 0 && grantable.every((key) => selected.has(key));
          return (
            <fieldset key={group.label} className="rounded-[var(--radius-card)] border border-line">
              <legend className="sr-only">{group.label}</legend>
              <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2/60 px-4 py-2.5">
                <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
                  {group.label} · {onCount}/{keys.length}
                </span>
                {grantable.length > 0 ? (
                  <button
                    type="button"
                    className="text-[12px] font-medium text-primary hover:underline"
                    onClick={() => toggleGroup(keys, !allOn)}
                  >
                    {allOn ? "Clear" : "Select all"}
                  </button>
                ) : null}
              </div>
              <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2">
                {group.permissions.map((permission) => {
                  const held = can(permission.key);
                  const requiredBy = needed.get(permission.key);
                  return (
                    <Checkbox
                      key={permission.key}
                      label={permission.description}
                      checked={selected.has(permission.key) || Boolean(requiredBy)}
                      disabled={!held || Boolean(requiredBy)}
                      onChange={(event) => toggle(permission.key, event.target.checked)}
                      className={cn(!held && "cursor-not-allowed opacity-55", requiredBy && "cursor-default")}
                      hint={
                        !held
                          ? "You don't have this access, so you can't grant it"
                          : requiredBy
                            ? `Needed for: ${descriptions.get(requiredBy) ?? requiredBy}`
                            : undefined
                      }
                    />
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        {editing ? null : (
          <p className="flex items-center gap-1.5 text-[12px] text-faint">
            <Badge tone="neutral">Tip</Badge> Give the role to someone from Members, or pick it when inviting.
          </p>
        )}
      </form>
    </Modal>
  );
}
