import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../../tenancy/tenant.decorators.js';
import {
  type AccountLedgerQuery,
  accountLedgerQuerySchema,
  type GeneralLedgerQuery,
  generalLedgerQuerySchema,
  type TrialBalanceQuery,
  trialBalanceQuerySchema,
} from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

const id = z.uuid('Not a valid id');

/** Ledger reports of one company, in the organisation named by X-Organisation-Id. */
@Controller('legal-entities/:entityId/reports')
@RequirePermissions('reports.view')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('trial-balance')
  trialBalance(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: trialBalanceQuerySchema }) query: TrialBalanceQuery,
  ) {
    return this.reports.trialBalance(tenant, entityId, query);
  }

  @Get('general-ledger')
  generalLedger(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: generalLedgerQuerySchema }) query: GeneralLedgerQuery,
  ) {
    return this.reports.generalLedger(tenant, entityId, query);
  }

  @Get('general-ledger/:accountId')
  accountLedger(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('accountId', { schema: id }) accountId: string,
    @Query({ schema: accountLedgerQuerySchema }) query: AccountLedgerQuery,
  ) {
    return this.reports.accountLedger(tenant, entityId, accountId, query);
  }
}
