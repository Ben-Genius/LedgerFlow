import { Controller, Get, Query } from '@nestjs/common';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import {
  AuditService,
  type ListAuditQuery,
  listAuditQuerySchema,
} from './audit.service.js';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Query({ schema: listAuditQuerySchema }) query: ListAuditQuery,
  ) {
    return this.audit.list(tenant, query);
  }

  @Get('actors')
  @RequirePermissions('audit.view')
  actors(@CurrentTenant() tenant: TenantRequestContext) {
    return this.audit.actors(tenant);
  }
}
