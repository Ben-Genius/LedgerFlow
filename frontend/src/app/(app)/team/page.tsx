"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Clock3,
  Crown,
  Link2,
  MailPlus,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  UserCog,
  UsersRound,
  XCircle,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { teamApi } from "@/lib/api/endpoints";
import type { InviteResult, TeamInvitation, TeamMember, TeamRolesResponse } from "@/lib/api/types";
import { formatDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Avatar, EmptyState, Menu, MenuItem, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableWrap, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { ErrorBlock, NoCompany } from "@/components/finance/states";
import { InviteModal, MemberModal } from "@/components/team/team-modals";

type Tab = "members" | "invitations" | "roles";

function companiesLabel(allEntities: boolean, entities: { name: string }[]): string {
  if (allEntities) return "All companies";
  if (entities.length === 0) return "No companies";
  return entities.length <= 2 ? entities.map((entity) => entity.name).join(", ") : `${entities[0].name} +${entities.length - 1}`;
}

export default function TeamPage() {
  const { organisation, can, ready } = useOrg();
  const toast = useToast();
  const orgId = organisation?.id ?? null;
  const [tab, setTab] = useState<Tab>("members");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shownResult, setShownResult] = useState<InviteResult | null>(null);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [confirm, setConfirm] = useState<
    { kind: "suspend" | "reactivate"; member: TeamMember } | { kind: "revoke"; invitation: TeamInvitation } | null
  >(null);
  const [busy, setBusy] = useState(false);

  const allowed = can("users.view");
  const members = useApi<TeamMember[]>(orgId && allowed ? "/team/members" : null);
  const invitations = useApi<TeamInvitation[]>(orgId && allowed ? "/team/invitations" : null);
  const roles = useApi<TeamRolesResponse>(orgId && allowed ? "/team/roles" : null);

  const canInvite = can("users.invite");
  const canManage = can("users.manage");
  const entities = organisation?.legalEntities ?? [];
  const roleList = roles.data?.roles ?? [];

  const counts = useMemo(() => {
    const rows = members.data ?? [];
    const pending = invitations.data ?? [];
    return {
      active: rows.filter((m) => m.status === "ACTIVE").length,
      suspended: rows.filter((m) => m.status === "SUSPENDED").length,
      owners: rows.filter((m) => m.status === "ACTIVE" && m.role?.key === "owner").length,
      pending: pending.filter((i) => !i.expired).length,
      expired: pending.filter((i) => i.expired).length,
    };
  }, [members.data, invitations.data]);

  if (!ready || !organisation || !orgId) return <NoCompany />;

  if (!allowed) {
    return (
      <div className="space-y-5">
        <PageHeader title="Team & roles" />
        <Card>
          <EmptyState
            icon={<UsersRound className="size-5" />}
            title="The team list is restricted"
            description="Your role cannot see the members of this organisation. Ask an owner or administrator."
          />
        </Card>
      </div>
    );
  }

  /** You can manage someone only if you hold every permission their role has. */
  const manageable = (member: TeamMember) =>
    canManage && !member.isYou && (roleList.find((role) => role.id === member.role?.id)?.assignable ?? false);

  function refresh() {
    void members.mutate();
    void invitations.mutate();
    void roles.mutate();
  }

  async function renew(invitation: TeamInvitation) {
    if (!orgId) return;
    try {
      const result = await teamApi.renew(orgId, invitation.id);
      setShownResult(result);
      setInviteOpen(true);
      void invitations.mutate();
    } catch (caught) {
      toast.error(errorMessage(caught, "Could not create a new link."));
    }
  }

  async function runConfirm() {
    if (!confirm || !orgId) return;
    setBusy(true);
    try {
      if (confirm.kind === "revoke") {
        await teamApi.revoke(orgId, confirm.invitation.id);
        toast.success("Invite cancelled", "The link no longer works.");
      } else {
        await teamApi.updateMember(orgId, confirm.member.id, {
          status: confirm.kind === "suspend" ? "SUSPENDED" : "ACTIVE",
        });
        toast.success(confirm.kind === "suspend" ? "Member suspended" : "Member reactivated");
      }
      setConfirm(null);
      refresh();
    } catch (caught) {
      toast.error(errorMessage(caught, "Could not save that change."));
    } finally {
      setBusy(false);
    }
  }

  const loading = members.isLoading && !members.data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team & roles"
        description="Invite the people who keep the books with you, and decide what each of them can see and change."
        actions={
          canInvite ? (
            <Button
              variant="primary"
              onClick={() => {
                setShownResult(null);
                setInviteOpen(true);
              }}
              disabled={!roles.data}
            >
              <MailPlus className="size-4" /> Invite someone
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard
          label="Active members"
          icon={<UsersRound />}
          tone="primary"
          value={loading ? "—" : String(counts.active)}
          hint={counts.suspended ? `${counts.suspended} suspended` : "Everyone can sign in"}
        />
        <StatCard
          label="Pending invites"
          icon={<Clock3 />}
          tone="warning"
          value={invitations.data ? String(counts.pending) : "—"}
          hint={counts.expired ? `${counts.expired} expired · send a new link` : "Links work once, for 7 days"}
        />
        <StatCard
          label="Owners"
          icon={<Crown />}
          tone="accent"
          value={loading ? "—" : String(counts.owners)}
          info="Owners have full control. LedgerFlow always keeps at least one."
          hint={counts.owners === 1 ? "Consider a second owner as backup" : "Full control"}
        />
      </div>

      <Tabs
        value={tab}
        onChange={(next) => setTab(next as Tab)}
        items={[
          { value: "members", label: `Members${members.data ? ` · ${members.data.length}` : ""}` },
          { value: "invitations", label: `Invitations${invitations.data?.length ? ` · ${invitations.data.length}` : ""}` },
          { value: "roles", label: "Roles" },
        ]}
      />

      {members.error ? <ErrorBlock message={errorMessage(members.error)} onRetry={() => members.mutate()} /> : null}

      {tab === "members" ? (
        <Card className="overflow-hidden">
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <Th>Member</Th>
                  <Th className="hidden sm:table-cell">Role</Th>
                  <Th className="hidden md:table-cell">Companies</Th>
                  <Th className="hidden lg:table-cell">Last active</Th>
                  <Th className="hidden sm:table-cell">Status</Th>
                  <Th className="w-12" />
                </tr>
              </THead>
              <TBody>
                {loading
                  ? Array.from({ length: 3 }).map((_, index) => (
                      <Tr key={index}>
                        <Td colSpan={6}>
                          <Skeleton className="h-8 w-full" />
                        </Td>
                      </Tr>
                    ))
                  : (members.data ?? []).map((member) => (
                      <Tr key={member.id} className={cn(member.status === "SUSPENDED" && "opacity-65")}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <Avatar name={member.fullName} />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-[13.5px] font-medium">
                                {member.fullName}
                                {member.isYou ? <Badge tone="primary">You</Badge> : null}
                              </p>
                              <p className="truncate text-[12px] text-faint">{member.email}</p>
                              <p className="mt-0.5 text-[12px] text-muted sm:hidden">
                                {member.role?.name ?? "No role"}
                                {member.status === "SUSPENDED" ? " · Suspended" : null}
                              </p>
                            </div>
                          </div>
                        </Td>
                        <Td className="hidden sm:table-cell">
                          <span className="inline-flex items-center gap-1.5 text-[13px]">
                            {member.role?.key === "owner" ? <Crown className="size-3.5 text-accent" /> : null}
                            {member.role?.name ?? "No role"}
                          </span>
                        </Td>
                        <Td className="hidden text-[13px] text-muted md:table-cell">
                          {companiesLabel(member.allEntities, member.legalEntities)}
                        </Td>
                        <Td className="hidden whitespace-nowrap text-[13px] text-muted lg:table-cell">
                          {member.lastActiveAt ? timeAgo(member.lastActiveAt) : "Never"}
                        </Td>
                        <Td className="hidden sm:table-cell">
                          {member.status === "ACTIVE" ? (
                            <Badge tone="success" dot>
                              Active
                            </Badge>
                          ) : (
                            <Badge tone="warning" dot>
                              Suspended
                            </Badge>
                          )}
                        </Td>
                        <Td>
                          {manageable(member) ? (
                            <Menu
                              trigger={
                                <button
                                  className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
                                  aria-label={`Actions for ${member.fullName}`}
                                >
                                  <MoreHorizontal className="size-4" />
                                </button>
                              }
                            >
                              <MenuItem icon={<UserCog className="size-3.5" />} onClick={() => setEditing(member)}>
                                Change role and access
                              </MenuItem>
                              {member.status === "ACTIVE" ? (
                                <MenuItem
                                  icon={<PauseCircle className="size-3.5" />}
                                  danger
                                  onClick={() => setConfirm({ kind: "suspend", member })}
                                >
                                  Suspend
                                </MenuItem>
                              ) : (
                                <MenuItem
                                  icon={<PlayCircle className="size-3.5" />}
                                  onClick={() => setConfirm({ kind: "reactivate", member })}
                                >
                                  Reactivate
                                </MenuItem>
                              )}
                            </Menu>
                          ) : null}
                        </Td>
                      </Tr>
                    ))}
              </TBody>
            </Table>
          </TableWrap>
          {members.data && members.data.length === 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
              <p className="text-[13px] text-muted">
                It&apos;s just you so far. Invite an accountant, approver or viewer to share the work.
              </p>
              {canInvite ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setShownResult(null);
                    setInviteOpen(true);
                  }}
                >
                  <MailPlus className="size-3.5" /> Invite someone
                </Button>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === "invitations" ? (
        <Card className="overflow-hidden">
          {invitations.data && invitations.data.length === 0 ? (
            <EmptyState
              icon={<Link2 className="size-5" />}
              title="No pending invites"
              description="Invites you create appear here until they are accepted, cancelled or replaced."
            />
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <Th>Invited</Th>
                    <Th className="hidden sm:table-cell">Role</Th>
                    <Th className="hidden md:table-cell">Companies</Th>
                    <Th className="hidden lg:table-cell">Invited by</Th>
                    <Th>Expires</Th>
                    <Th className="w-12" />
                  </tr>
                </THead>
                <TBody>
                  {(invitations.data ?? []).map((invitation) => (
                    <Tr key={invitation.id}>
                      <Td>
                        <p className="truncate text-[13.5px] font-medium">{invitation.fullName ?? invitation.email}</p>
                        {invitation.fullName ? <p className="truncate text-[12px] text-faint">{invitation.email}</p> : null}
                        <p className="mt-0.5 text-[12px] text-muted sm:hidden">{invitation.role.name}</p>
                      </Td>
                      <Td className="hidden text-[13px] sm:table-cell">{invitation.role.name}</Td>
                      <Td className="hidden text-[13px] text-muted md:table-cell">
                        {companiesLabel(invitation.allEntities, invitation.legalEntities)}
                      </Td>
                      <Td className="hidden text-[13px] text-muted lg:table-cell">
                        {invitation.invitedBy ?? "—"} · {timeAgo(invitation.createdAt)}
                      </Td>
                      <Td className="whitespace-nowrap">
                        {invitation.expired ? (
                          <Badge tone="danger" dot>
                            Expired
                          </Badge>
                        ) : (
                          <span className="text-[13px] text-muted">{formatDate(invitation.expiresAt)}</span>
                        )}
                      </Td>
                      <Td>
                        {canInvite ? (
                          <Menu
                            trigger={
                              <button
                                className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
                                aria-label={`Actions for the invite to ${invitation.email}`}
                              >
                                <MoreHorizontal className="size-4" />
                              </button>
                            }
                          >
                            <MenuItem icon={<Link2 className="size-3.5" />} onClick={() => void renew(invitation)}>
                              New link
                            </MenuItem>
                            <MenuItem
                              icon={<XCircle className="size-3.5" />}
                              danger
                              onClick={() => setConfirm({ kind: "revoke", invitation })}
                            >
                              Cancel invite
                            </MenuItem>
                          </Menu>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </Card>
      ) : null}

      {tab === "roles" ? <RolesView data={roles.data} /> : null}

      <InviteModal
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setShownResult(null);
        }}
        orgId={orgId}
        organisationName={organisation.name}
        roles={roleList}
        entities={entities}
        onInvited={refresh}
        shownResult={shownResult}
      />

      <MemberModal
        member={editing}
        onClose={() => setEditing(null)}
        orgId={orgId}
        roles={roleList}
        entities={entities}
        onSaved={() => {
          toast.success("Access updated");
          refresh();
        }}
      />

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        size="sm"
        title={
          confirm?.kind === "revoke"
            ? "Cancel this invite?"
            : confirm?.kind === "suspend"
              ? `Suspend ${confirm.member.fullName}?`
              : confirm
                ? `Reactivate ${confirm.member.fullName}?`
                : ""
        }
        description={
          confirm?.kind === "revoke"
            ? `The link sent to ${confirm.invitation.email} stops working. You can invite them again later.`
            : confirm?.kind === "suspend"
              ? "They lose access to this organisation at once. Everything they recorded stays, credited to them."
              : "They get back the role and companies they had."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep as is
            </Button>
            <Button variant={confirm?.kind === "reactivate" ? "primary" : "danger"} loading={busy} onClick={runConfirm}>
              {confirm?.kind === "revoke" ? "Cancel invite" : confirm?.kind === "suspend" ? "Suspend" : "Reactivate"}
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm</span>
      </Modal>
    </div>
  );
}

/** What each role can do: role cards, then a permission matrix grouped by area. */
function RolesView({ data }: { data: TeamRolesResponse | undefined }) {
  if (!data) return <Skeleton className="h-96 w-full" />;
  const { roles, groups } = data;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {roles.map((role) => (
          <div key={role.id} className="flex flex-col rounded-[var(--radius-frame)] border border-line bg-surface-2 p-1">
            <div className="flex-1 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
              <p className="flex items-center gap-1.5 text-[14px] font-medium">
                {role.key === "owner" ? <Crown className="size-3.5 text-accent" /> : <ShieldCheck className="size-3.5 text-primary" />}
                {role.name}
              </p>
              <p className="mt-1 text-[12.5px] leading-[1.45] text-muted">{role.description}</p>
            </div>
            <div className="flex items-center justify-between px-3 pb-1 pt-1.5 text-[12px] text-muted">
              <span>
                {role.memberCount} member{role.memberCount === 1 ? "" : "s"}
              </span>
              <span className="font-mono">{role.permissions.length} permissions</span>
            </div>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <TableWrap scroll>
          <Table className="min-w-[720px]">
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
    </div>
  );
}
