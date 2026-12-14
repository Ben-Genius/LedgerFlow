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
  Put,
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
  type CorrectTransactionInput,
  type CreateTransactionInput,
  correctTransactionSchema,
  createTransactionSchema,
  updateTransactionSchema,
  type ImportTransactionsInput,
  importTransactionsSchema,
  type PostManyTransactionsInput,
  type SetOpeningBalanceInput,
  setOpeningBalanceSchema,
  postManyTransactionsSchema,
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

  @Put(':accountId/opening-balance')
  @RequirePermissions('accounts.opening_balance')
  setOpeningBalance(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
    @Body({ schema: setOpeningBalanceSchema }) body: SetOpeningBalanceInput,
  ) {
    return this.accounts.setOpeningBalance(tenant, entityId, accountId, body);
  }

  @Post(':accountId/opening-balance/lock')
  @RequirePermissions('accounts.opening_balance')
  @HttpCode(HttpStatus.OK)
  lockOpeningBalance(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
  ) {
    return this.accounts.lockOpeningBalance(tenant, entityId, accountId);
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

  /** A bank, MoMo or cash statement as drafts; `dryRun` checks every row and saves nothing. */
  @Post('import')
  @RequirePermissions('imports.manage', 'transactions.create')
  @HttpCode(HttpStatus.OK)
  import(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: importTransactionsSchema }) body: ImportTransactionsInput,
  ) {
    return this.transactions.importRows(tenant, entityId, body);
  }

  @Post('post-many')
  @RequirePermissions('transactions.post')
  @HttpCode(HttpStatus.OK)
  postMany(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: postManyTransactionsSchema }) body: PostManyTransactionsInput,
  ) {
    return this.transactions.postMany(tenant, entityId, body.ids);
  }

  @Post('delete-many')
  @RequirePermissions('transactions.create')
  @HttpCode(HttpStatus.OK)
  deleteMany(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: postManyTransactionsSchema }) body: PostManyTransactionsInput,
  ) {
    return this.transactions.deleteMany(tenant, entityId, body.ids);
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

  /** Edits a draft, sent whole as when it was created. */
  @Patch(':transactionId')
  @RequirePermissions('transactions.create')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
    @Body({ schema: updateTransactionSchema }) body: CreateTransactionInput,
  ) {
    return this.transactions.update(tenant, entityId, transactionId, body);
  }

  /** Voids a posted transaction and posts the corrected copy, in one step. */
  @Post(':transactionId/correct')
  @RequirePermissions('transactions.post', 'transactions.create')
  correct(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('transactionId', { schema: id }) transactionId: string,
    @Body({ schema: correctTransactionSchema }) body: CorrectTransactionInput,
  ) {
    return this.transactions.correct(tenant, entityId, transactionId, body);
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
