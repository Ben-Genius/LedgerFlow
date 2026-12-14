import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../../tenancy/tenant.decorators.js';
import {
  type CreateAccountInput,
  createAccountSchema,
  type ListAccountsQuery,
  listAccountsQuerySchema,
  type UpdateAccountInput,
  updateAccountSchema,
} from './chart-of-accounts.schemas.js';
import { ChartOfAccountsService } from './chart-of-accounts.service.js';

const id = z.uuid('Not a valid id');

/** The chart of accounts of one company, in the organisation named by X-Organisation-Id. */
@Controller('legal-entities/:entityId/accounts')
export class ChartOfAccountsController {
  constructor(private readonly accounts: ChartOfAccountsService) {}

  @Get()
  @RequirePermissions('accounting.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listAccountsQuerySchema }) query: ListAccountsQuery,
  ) {
    return this.accounts.list(tenant, entityId, query);
  }

  @Post()
  @RequirePermissions('accounting.manage')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createAccountSchema }) body: CreateAccountInput,
  ) {
    return this.accounts.create(tenant, entityId, body);
  }

  @Patch(':accountId')
  @RequirePermissions('accounting.manage')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
    @Body({ schema: updateAccountSchema }) body: UpdateAccountInput,
  ) {
    return this.accounts.update(tenant, entityId, accountId, body);
  }

  /** Deletes an account that was never used; a used account is archived instead. */
  @Delete(':accountId')
  @HttpCode(204)
  @RequirePermissions('accounting.manage')
  async remove(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
  ) {
    await this.accounts.remove(tenant, entityId, accountId);
  }
}
