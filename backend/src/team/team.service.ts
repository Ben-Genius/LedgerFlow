import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  OWNER_ROLE_KEY,
  PERMISSION_GROUPS,
  PERMISSION_REQUIRES,
  PERMISSIONS,
  type PermissionKey,
  SYSTEM_ROLES,
  withRequiredPermissions,
} from '../auth/permissions.catalog.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';

/** How long an invite link works. */
export const INVITATION_TTL_DAYS = 7;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(320));

const access = {
  allEntities: z.boolean().default(true),
  legalEntityIds: z.array(z.uuid()).max(200).default([]),
};

export const inviteSchema = z.object({
  email,
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(200).optional(),
  roleId: z.uuid('Choose a role'),
  ...access,
});
export type InviteInput = z.output<typeof inviteSchema>;

export const updateMemberSchema = z
  .object({
    roleId: z.uuid().optional(),
    allEntities: z.boolean().optional(),
    legalEntityIds: z.array(z.uuid()).max(200).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), 'Nothing to change');
export type UpdateMemberInput = z.output<typeof updateMemberSchema>;

const permissionKey = z.enum(Object.keys(PERMISSIONS) as [PermissionKey, ...PermissionKey[]], 'Unknown permission');

export const roleSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(permissionKey).min(1, 'Choose at least one permission').max(200),
});
export type RoleInput = z.output<typeof roleSchema>;

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const SYSTEM_ORDER = new Map<string, number>(SYSTEM_ROLES.map((role, index) => [role.key, index]));

type RoleWithPermissions = { id: string; key: string; name: string; permissions: string[] };

/**
 * Members, roles and invitations of one organisation. Two rules guard every change:
 * a member can only hand out roles whose permissions they hold themselves, and an
 * organisation always keeps at least one active owner.
 */
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  private ctx(tenant: TenantRequestContext) {
    return { userId: tenant.userId, organisationId: tenant.organisationId };
  }

  async members(tenant: TenantRequestContext) {
    const rows = await this.prisma.withContext(this.ctx(tenant), (tx) =>
      tx.membership.findMany({
        where: { organisationId: tenant.organisationId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        orderBy: [{ status: 'asc' }, { joinedAt: 'asc' }],
        select: {
          id: true,
          status: true,
          allEntities: true,
          joinedAt: true,
          createdAt: true,
          user: { select: { id: true, fullName: true, email: true, lastLoginAt: true } },
          invitedBy: { select: { fullName: true } },
          roles: { select: { role: { select: { id: true, key: true, name: true } } } },
          entityAccess: { select: { legalEntity: { select: { id: true, name: true } } } },
        },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      userId: row.user.id,
      fullName: row.user.fullName,
      email: row.user.email,
      status: row.status,
      role: row.roles[0]?.role ?? null,
      allEntities: row.allEntities,
      legalEntities: row.entityAccess.map((access) => access.legalEntity),
      joinedAt: row.joinedAt ?? row.createdAt,
      invitedBy: row.invitedBy?.fullName ?? null,
      lastActiveAt: row.user.lastLoginAt,
      isYou: row.user.id === tenant.userId,
    }));
  }

  async roles(tenant: TenantRequestContext) {
    const rows = await this.prisma.withContext(this.ctx(tenant), (tx) =>
      tx.role.findMany({
        where: { organisationId: tenant.organisationId },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          isSystem: true,
          permissions: { select: { permission: { select: { key: true } } } },
          memberships: { select: { membershipId: true, membership: { select: { status: true } } } },
        },
      }),
    );
    const roles = rows
      .map((role) => ({
        id: role.id,
        key: role.key,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        memberCount: role.memberships.filter((m) => m.membership.status === 'ACTIVE').length,
        permissions: role.permissions.map((p) => p.permission.key).sort(),
        // The caller may hand this role out only if they hold all of its permissions.
        assignable: role.permissions.every((p) => tenant.permissions.has(p.permission.key)),
        // Custom roles only, never one the caller holds (they could lock themselves out).
        editable:
          !role.isSystem &&
          tenant.permissions.has('roles.manage') &&
          role.permissions.every((p) => tenant.permissions.has(p.permission.key)) &&
          !role.memberships.some((m) => m.membershipId === tenant.membershipId),
      }))
      .sort(
        (a, b) =>
          (SYSTEM_ORDER.get(a.key) ?? 99) - (SYSTEM_ORDER.get(b.key) ?? 99) || a.name.localeCompare(b.name),
      );
    return {
      roles,
      groups: PERMISSION_GROUPS.map((group) => ({
        label: group.label,
        permissions: group.keys.map((key) => ({ key, description: PERMISSIONS[key] })),
      })),
      requires: PERMISSION_REQUIRES,
    };
  }

  async createRole(tenant: TenantRequestContext, input: RoleInput) {
    const permissions = this.grantable(tenant, input.permissions);
    return this.prisma.withContext(this.ctx(tenant), async (tx) => {
      await this.assertNameFree(tx, tenant, input.name);
      const role = await tx.role.create({
        data: {
          organisationId: tenant.organisationId,
          key: `custom_${randomBytes(6).toString('hex')}`,
          name: input.name,
          description: input.description || null,
          isSystem: false,
        },
        select: { id: true },
      });
      await this.setPermissions(tx, role.id, permissions);
      return role;
    });
  }

  async updateRole(tenant: TenantRequestContext, roleId: string, input: RoleInput) {
    const permissions = this.grantable(tenant, input.permissions);
    await this.prisma.withContext(this.ctx(tenant), async (tx) => {
      await this.customRole(tx, tenant, roleId);
      await this.assertNameFree(tx, tenant, input.name, roleId);
      await tx.role.update({
        where: { id: roleId },
        data: { name: input.name, description: input.description || null },
      });
      await tx.rolePermission.deleteMany({ where: { roleId } });
      await this.setPermissions(tx, roleId, permissions);
    });
  }

  async deleteRole(tenant: TenantRequestContext, roleId: string): Promise<void> {
    await this.prisma.withContext(this.ctx(tenant), async (tx) => {
      await this.customRole(tx, tenant, roleId);
      const [members, invites] = await Promise.all([
        tx.membershipRole.count({ where: { roleId } }),
        tx.invitation.count({ where: { roleId, acceptedAt: null, revokedAt: null } }),
      ]);
      if (members > 0 || invites > 0) {
        const parts = [
          members ? `${members} member${members === 1 ? '' : 's'}` : null,
          invites ? `${invites} open invite${invites === 1 ? '' : 's'}` : null,
        ].filter(Boolean);
        throw new ConflictException(`Move ${parts.join(' and ')} to another role first`);
      }
      await tx.role.delete({ where: { id: roleId } });
    });
  }

  /** Adds what the permissions need, then refuses any the caller does not hold. */
  private grantable(tenant: TenantRequestContext, keys: PermissionKey[]): PermissionKey[] {
    const permissions = withRequiredPermissions(keys);
    const missing = permissions.filter((key) => !tenant.permissions.has(key));
    if (missing.length > 0) {
      throw new ForbiddenException(`You cannot grant access you do not have: ${missing.join(', ')}`);
    }
    return permissions;
  }

  /** A custom role of this organisation that the caller may change. */
  private async customRole(tx: Tx, tenant: TenantRequestContext, roleId: string): Promise<void> {
    const role = await tx.role.findFirst({
      where: { id: roleId, organisationId: tenant.organisationId },
      select: {
        isSystem: true,
        permissions: { select: { permission: { select: { key: true } } } },
        memberships: { where: { membershipId: tenant.membershipId }, select: { membershipId: true } },
      },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) {
      throw new BadRequestException('Built-in roles cannot be changed. Duplicate it to make your own version.');
    }
    if (role.memberships.length > 0) {
      throw new ForbiddenException('You cannot change the role you hold yourself');
    }
    if (role.permissions.some((p) => !tenant.permissions.has(p.permission.key))) {
      throw new ForbiddenException('This role has access you do not have, so you cannot change it');
    }
  }

  private async assertNameFree(tx: Tx, tenant: TenantRequestContext, name: string, exceptId?: string) {
    const clash = await tx.role.findFirst({
      where: {
        organisationId: tenant.organisationId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`There is already a role called ${name}`);
  }

  private async setPermissions(tx: Tx, roleId: string, keys: PermissionKey[]): Promise<void> {
    const rows = await tx.permission.findMany({ where: { key: { in: keys } }, select: { id: true } });
    await tx.rolePermission.createMany({ data: rows.map((p) => ({ roleId, permissionId: p.id })) });
  }

  async invitations(tenant: TenantRequestContext) {
    const rows = await this.prisma.withContext(this.ctx(tenant), (tx) =>
      tx.invitation.findMany({
        where: { organisationId: tenant.organisationId, acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          allEntities: true,
          legalEntityIds: true,
          expiresAt: true,
          createdAt: true,
          role: { select: { id: true, key: true, name: true } },
          invitedBy: { select: { fullName: true } },
        },
      }),
    );
    const entityIds = [...new Set(rows.flatMap((row) => row.legalEntityIds))];
    const entities = entityIds.length
      ? await this.prisma.withContext(this.ctx(tenant), (tx) =>
          tx.legalEntity.findMany({ where: { id: { in: entityIds } }, select: { id: true, name: true } }),
        )
      : [];
    const names = new Map(entities.map((entity) => [entity.id, entity]));
    const now = Date.now();
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      role: row.role,
      allEntities: row.allEntities,
      legalEntities: row.legalEntityIds.flatMap((id) => names.get(id) ?? []),
      invitedBy: row.invitedBy?.fullName ?? null,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      expired: row.expiresAt.getTime() <= now,
    }));
  }

  /** Creates an invitation and returns its one-time token. Inviting the same email again replaces the old link. */
  async invite(tenant: TenantRequestContext, input: InviteInput) {
    return this.prisma.withContext(this.ctx(tenant), async (tx) => {
      const role = await this.loadRole(tx, tenant, input.roleId);
      this.assertCanGrant(tenant, role);
      await this.checkEntities(tx, tenant, input.allEntities, input.legalEntityIds);

      const member = await tx.membership.findFirst({
        where: { organisationId: tenant.organisationId, user: { email: input.email } },
        select: { status: true },
      });
      if (member?.status === 'ACTIVE') {
        throw new ConflictException(`${input.email} is already a member of this organisation`);
      }

      await tx.invitation.updateMany({
        where: { organisationId: tenant.organisationId, email: input.email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      const token = randomBytes(32).toString('base64url');
      const invitation = await tx.invitation.create({
        data: {
          organisationId: tenant.organisationId,
          email: input.email,
          fullName: input.fullName,
          roleId: role.id,
          allEntities: input.allEntities,
          legalEntityIds: input.allEntities ? [] : [...new Set(input.legalEntityIds)],
          tokenHash: hashInvitationToken(token),
          expiresAt: this.expiry(),
          invitedByUserId: tenant.userId,
        },
        select: { id: true, email: true, expiresAt: true },
      });
      return { invitation: { ...invitation, role: { id: role.id, name: role.name } }, token };
    });
  }

  /** Issues a fresh link for an open invitation; the previous link stops working. */
  async renewInvitation(tenant: TenantRequestContext, invitationId: string) {
    return this.prisma.withContext(this.ctx(tenant), async (tx) => {
      const invitation = await this.openInvitation(tx, tenant, invitationId);
      const role = await this.loadRole(tx, tenant, invitation.roleId);
      this.assertCanGrant(tenant, role);
      const token = randomBytes(32).toString('base64url');
      const updated = await tx.invitation.update({
        where: { id: invitation.id },
        data: { tokenHash: hashInvitationToken(token), expiresAt: this.expiry() },
        select: { id: true, email: true, expiresAt: true },
      });
      return { invitation: { ...updated, role: { id: role.id, name: role.name } }, token };
    });
  }

  async revokeInvitation(tenant: TenantRequestContext, invitationId: string): Promise<void> {
    await this.prisma.withContext(this.ctx(tenant), async (tx) => {
      const invitation = await this.openInvitation(tx, tenant, invitationId);
      await tx.invitation.update({ where: { id: invitation.id }, data: { revokedAt: new Date() } });
    });
  }

  async updateMember(tenant: TenantRequestContext, membershipId: string, input: UpdateMemberInput) {
    await this.prisma.withContext(this.ctx(tenant), async (tx) => {
      const member = await tx.membership.findFirst({
        where: { id: membershipId, organisationId: tenant.organisationId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        select: {
          id: true,
          userId: true,
          status: true,
          allEntities: true,
          roles: {
            select: {
              role: { select: { id: true, key: true, permissions: { select: { permission: { select: { key: true } } } } } },
            },
          },
        },
      });
      if (!member) throw new NotFoundException('Member not found');
      if (member.userId === tenant.userId) {
        throw new BadRequestException('You cannot change your own access. Ask another owner or administrator.');
      }

      // You may only manage someone whose access you fully hold yourself.
      for (const { role } of member.roles) {
        if (role.permissions.some((p) => !tenant.permissions.has(p.permission.key))) {
          throw new ForbiddenException('Only a member with at least the same access can change this person.');
        }
      }

      const wasOwner = member.roles.some(({ role }) => role.key === OWNER_ROLE_KEY);
      let newRole: RoleWithPermissions | null = null;
      if (input.roleId) {
        newRole = await this.loadRole(tx, tenant, input.roleId);
        this.assertCanGrant(tenant, newRole);
      }
      const losesOwner =
        wasOwner &&
        member.status === 'ACTIVE' &&
        ((newRole !== null && newRole.key !== OWNER_ROLE_KEY) || input.status === 'SUSPENDED');
      if (losesOwner) {
        const otherOwners = await tx.membership.count({
          where: {
            organisationId: tenant.organisationId,
            status: 'ACTIVE',
            id: { not: member.id },
            roles: { some: { role: { key: OWNER_ROLE_KEY } } },
          },
        });
        if (otherOwners === 0) {
          throw new BadRequestException('An organisation needs at least one active owner. Make someone else owner first.');
        }
      }

      if (newRole) {
        await tx.membershipRole.deleteMany({ where: { membershipId: member.id } });
        await tx.membershipRole.create({
          data: { organisationId: tenant.organisationId, membershipId: member.id, roleId: newRole.id },
        });
      }

      if (input.allEntities !== undefined || input.legalEntityIds !== undefined) {
        const allEntities = input.allEntities ?? member.allEntities;
        const ids = [...new Set(input.legalEntityIds ?? [])];
        await this.checkEntities(tx, tenant, allEntities, ids);
        await tx.entityAccess.deleteMany({ where: { membershipId: member.id } });
        if (!allEntities) {
          await tx.entityAccess.createMany({
            data: ids.map((legalEntityId) => ({
              organisationId: tenant.organisationId,
              membershipId: member.id,
              legalEntityId,
            })),
          });
        }
        await tx.membership.update({ where: { id: member.id }, data: { allEntities } });
      }

      if (input.status && input.status !== member.status) {
        await tx.membership.update({ where: { id: member.id }, data: { status: input.status } });
      }
    });
  }

  private expiry(): Date {
    return new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  private async loadRole(tx: Tx, tenant: TenantRequestContext, roleId: string): Promise<RoleWithPermissions> {
    const role = await tx.role.findFirst({
      where: { id: roleId, organisationId: tenant.organisationId },
      select: { id: true, key: true, name: true, permissions: { select: { permission: { select: { key: true } } } } },
    });
    if (!role) throw new BadRequestException('Choose a role from this organisation');
    return { ...role, permissions: role.permissions.map((p) => p.permission.key) };
  }

  private assertCanGrant(tenant: TenantRequestContext, role: RoleWithPermissions): void {
    if (role.permissions.some((key) => !tenant.permissions.has(key))) {
      throw new ForbiddenException(`You cannot give the ${role.name} role: it has access you do not have.`);
    }
  }

  private async checkEntities(
    tx: Tx,
    tenant: TenantRequestContext,
    allEntities: boolean,
    legalEntityIds: string[],
  ): Promise<void> {
    if (allEntities) return;
    const ids = [...new Set(legalEntityIds)];
    if (ids.length === 0) throw new BadRequestException('Choose at least one company, or give access to all companies');
    const found = await tx.legalEntity.count({ where: { id: { in: ids }, organisationId: tenant.organisationId } });
    if (found !== ids.length) throw new BadRequestException('One of the chosen companies is not in this organisation');
  }

  private async openInvitation(tx: Tx, tenant: TenantRequestContext, invitationId: string) {
    const invitation = await tx.invitation.findFirst({
      where: { id: invitationId, organisationId: tenant.organisationId, acceptedAt: null, revokedAt: null },
      select: { id: true, roleId: true },
    });
    if (!invitation) throw new NotFoundException('Invitation not found, or already used or cancelled');
    return invitation;
  }
}
