import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import {
  type InviteInput,
  inviteSchema,
  type RoleInput,
  roleSchema,
  TeamService,
  type UpdateMemberInput,
  updateMemberSchema,
} from './team.service.js';

const id = z.uuid('Not a valid id');

/** Members, roles and invite links of the organisation named by X-Organisation-Id. */
@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('members')
  @RequirePermissions('users.view')
  members(@CurrentTenant() tenant: TenantRequestContext) {
    return this.team.members(tenant);
  }

  @Patch('members/:membershipId')
  @RequirePermissions('users.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateMember(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('membershipId', { schema: id }) membershipId: string,
    @Body({ schema: updateMemberSchema }) body: UpdateMemberInput,
  ): Promise<void> {
    await this.team.updateMember(tenant, membershipId, body);
  }

  @Get('roles')
  @RequirePermissions('users.view')
  roles(@CurrentTenant() tenant: TenantRequestContext) {
    return this.team.roles(tenant);
  }

  /** Custom roles. Built-in roles stay as they are; duplicate one to change it. */
  @Post('roles')
  @RequirePermissions('roles.manage')
  createRole(@CurrentTenant() tenant: TenantRequestContext, @Body({ schema: roleSchema }) body: RoleInput) {
    return this.team.createRole(tenant, body);
  }

  @Patch('roles/:roleId')
  @RequirePermissions('roles.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateRole(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('roleId', { schema: id }) roleId: string,
    @Body({ schema: roleSchema }) body: RoleInput,
  ): Promise<void> {
    await this.team.updateRole(tenant, roleId, body);
  }

  @Delete('roles/:roleId')
  @RequirePermissions('roles.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRole(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('roleId', { schema: id }) roleId: string,
  ): Promise<void> {
    await this.team.deleteRole(tenant, roleId);
  }

  @Get('invitations')
  @RequirePermissions('users.view')
  invitations(@CurrentTenant() tenant: TenantRequestContext) {
    return this.team.invitations(tenant);
  }

  /** The response carries the token once; only its hash is stored. */
  @Post('invitations')
  @RequirePermissions('users.invite')
  invite(@CurrentTenant() tenant: TenantRequestContext, @Body({ schema: inviteSchema }) body: InviteInput) {
    return this.team.invite(tenant, body);
  }

  @Post('invitations/:invitationId/renew')
  @RequirePermissions('users.invite')
  renew(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('invitationId', { schema: id }) invitationId: string,
  ) {
    return this.team.renewInvitation(tenant, invitationId);
  }

  @Delete('invitations/:invitationId')
  @RequirePermissions('users.invite')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('invitationId', { schema: id }) invitationId: string,
  ): Promise<void> {
    await this.team.revokeInvitation(tenant, invitationId);
  }
}
