import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CurrentTenant,
  RequirePermissions,
  TenantScoped,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import {
  type CreateLegalEntityInput,
  createLegalEntitySchema,
  legalEntityIdSchema,
  type UpdateLegalEntityInput,
  updateLegalEntitySchema,
} from './legal-entities.schemas.js';
import { LegalEntitiesService } from './legal-entities.service.js';

/** Companies (legal entities) of the organisation named in X-Organisation-Id. */
@TenantScoped()
@Controller('legal-entities')
export class LegalEntitiesController {
  constructor(private readonly entities: LegalEntitiesService) {}

  @Get()
  list(@CurrentTenant() tenant: TenantRequestContext) {
    return this.entities.list(tenant);
  }

  @Post()
  @RequirePermissions('entities.manage')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Body({ schema: createLegalEntitySchema }) body: CreateLegalEntityInput,
  ) {
    return this.entities.create(tenant, body);
  }

  @Patch(':id')
  @RequirePermissions('entities.manage')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('id', { schema: legalEntityIdSchema }) id: string,
    @Body({ schema: updateLegalEntitySchema }) body: UpdateLegalEntityInput,
  ) {
    return this.entities.update(tenant, id, body);
  }
}
