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
