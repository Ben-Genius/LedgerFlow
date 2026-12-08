import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../../tenancy/tenant.decorators.js';
import { PeriodsService } from './periods.service.js';

const id = z.uuid('Not a valid id');

/** Monthly accounting periods of one company. */
@Controller('legal-entities/:entityId/periods')
export class PeriodsController {
  constructor(private readonly periods: PeriodsService) {}

  @Get()
  @RequirePermissions('accounting.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
  ) {
    return this.periods.list(tenant, entityId);
  }

  @Post(':periodId/close')
  @RequirePermissions('periods.close')
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('periodId', { schema: id }) periodId: string,
  ) {
    return this.periods.close(tenant, entityId, periodId);
  }

  @Post(':periodId/reopen')
  @RequirePermissions('periods.close')
  @HttpCode(HttpStatus.OK)
  reopen(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('periodId', { schema: id }) periodId: string,
  ) {
    return this.periods.reopen(tenant, entityId, periodId);
  }
}
