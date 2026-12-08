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
} from '../../tenancy/tenant.decorators.js';
import {
  type CreateJournalInput,
  createJournalSchema,
  type ListJournalsQuery,
  listJournalsQuerySchema,
  type ReverseJournalInput,
  reverseJournalSchema,
  type UpdateJournalInput,
  updateJournalSchema,
} from './journals.schemas.js';
import { JournalsService } from './journals.service.js';

const id = z.uuid('Not a valid id');

/** Journal entries of one company, in the organisation named by X-Organisation-Id. */
@Controller('legal-entities/:entityId/journals')
export class JournalsController {
  constructor(private readonly journals: JournalsService) {}

  @Get()
  @RequirePermissions('accounting.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listJournalsQuerySchema }) query: ListJournalsQuery,
  ) {
    return this.journals.list(tenant, entityId, query);
  }

  @Get(':journalId')
  @RequirePermissions('accounting.view')
  get(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('journalId', { schema: id }) journalId: string,
  ) {
    return this.journals.get(tenant, entityId, journalId);
  }

  @Post()
  @RequirePermissions('journals.post')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createJournalSchema }) body: CreateJournalInput,
  ) {
    return this.journals.create(tenant, entityId, body);
  }

  @Patch(':journalId')
  @RequirePermissions('journals.post')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('journalId', { schema: id }) journalId: string,
    @Body({ schema: updateJournalSchema }) body: UpdateJournalInput,
  ) {
    return this.journals.updateDraft(tenant, entityId, journalId, body);
  }

  @Delete(':journalId')
  @RequirePermissions('journals.post')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('journalId', { schema: id }) journalId: string,
  ): Promise<void> {
    await this.journals.deleteDraft(tenant, entityId, journalId);
  }

  @Post(':journalId/post')
  @RequirePermissions('journals.post')
  @HttpCode(HttpStatus.OK)
  post(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('journalId', { schema: id }) journalId: string,
  ) {
    return this.journals.post(tenant, entityId, journalId);
  }

  @Post(':journalId/reverse')
  @RequirePermissions('journals.post')
  reverse(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('journalId', { schema: id }) journalId: string,
    @Body({ schema: reverseJournalSchema }) body: ReverseJournalInput,
  ) {
    return this.journals.reverse(tenant, entityId, journalId, body);
  }
}
