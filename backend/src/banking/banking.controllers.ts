import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
} from '../tenancy/tenant.decorators.js';
import {
  type CreateFinancialAccountInput,
  createFinancialAccountSchema,
  type CreateTransactionInput,
  createTransactionSchema,
  type ListFinancialAccountsQuery,
  listFinancialAccountsQuerySchema,
  type ListTransactionsQuery,
  listTransactionsQuerySchema,
  type UpdateFinancialAccountInput,
  updateFinancialAccountSchema,
  type VoidTransactionInput,
  voidTransactionSchema,
} from './banking.schemas.js';
import { FinancialAccountsService } from './financial-accounts.service.js';
import { TransactionsService } from './transactions.service.js';

const id = z.uuid('Not a valid id');

/** Bank, mobile money and cash accounts of one company. */
@Controller('legal-entities/:entityId/financial-accounts')
export class FinancialAccountsController {
  constructor(private readonly accounts: FinancialAccountsService) {}

  @Get()
  @RequirePermissions('accounts.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listFinancialAccountsQuerySchema })
    query: ListFinancialAccountsQuery,
  ) {
    return this.accounts.list(tenant, entityId, query);
  }

  @Get(':accountId')
  @RequirePermissions('accounts.view')
  get(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
  ) {
    return this.accounts.get(tenant, entityId, accountId);
  }

  @Post()
  @RequirePermissions('accounts.manage')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createFinancialAccountSchema })
    body: CreateFinancialAccountInput,
  ) {
    return this.accounts.create(tenant, entityId, body);
  }

  @Patch(':accountId')
  @RequirePermissions('accounts.manage')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
    @Body({ schema: updateFinancialAccountSchema })
    body: UpdateFinancialAccountInput,
  ) {
    return this.accounts.update(tenant, entityId, accountId, body);
  }
}

/** Income, expenses and transfers of one company. */
@Controller('legal-entities/:entityId/transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Get()
  @RequirePermissions('transactions.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listTransactionsQuerySchema }) query: ListTransactionsQuery,
  ) {
    return this.transactions.list(tenant, entityId, query);
  }

  @Get(':transactionId')
  @RequirePermissions('transactions.view')
  get(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
  ) {
    return this.transactions.get(tenant, entityId, transactionId);
  }

  @Post()
  @RequirePermissions('transactions.create')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createTransactionSchema }) body: CreateTransactionInput,
  ) {
    return this.transactions.create(tenant, entityId, body);
  }

  @Post(':transactionId/post')
  @RequirePermissions('transactions.post')
  @HttpCode(HttpStatus.OK)
  post(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
  ) {
    return this.transactions.post(tenant, entityId, transactionId);
  }

  @Post(':transactionId/void')
  @RequirePermissions('transactions.post')
  @HttpCode(HttpStatus.OK)
  void(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
    @Body({ schema: voidTransactionSchema }) body: VoidTransactionInput,
  ) {
    return this.transactions.void(tenant, entityId, transactionId, body);
  }

  @Delete(':transactionId')
  @RequirePermissions('transactions.create')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
  ): Promise<void> {
    await this.transactions.deleteDraft(tenant, entityId, transactionId);
  }
}
