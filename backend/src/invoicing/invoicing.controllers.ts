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
  type Type,
} from '@nestjs/common';
import { z } from 'zod';
import type { PermissionKey } from '../auth/permissions.catalog.js';
import {
  CurrentTenant,
  RequirePermissions,
  TenantScoped,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import { ContactsService } from './contacts.service.js';
import { type Direction, InvoicesService } from './invoices.service.js';
import {
  type CreateContactInput,
  createContactSchema,
  type CreateInvoiceInput,
  createInvoiceSchema,
  type ListContactsQuery,
  listContactsQuerySchema,
  type ListInvoicesQuery,
  listInvoicesQuerySchema,
  type RecordPaymentInput,
  recordPaymentSchema,
  type UpdateContactInput,
  updateContactSchema,
  type UpdateInvoiceInput,
  updateInvoiceSchema,
  type VoidInvoiceInput,
  voidInvoiceSchema,
} from './invoicing.schemas.js';

const id = z.uuid('Not a valid id');

/**
 * Customers and suppliers. Which ones a member may see or change depends on their
 * receivables and payables permissions, so the checks are in the service.
 */
@Controller('legal-entities/:entityId/contacts')
@TenantScoped()
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listContactsQuerySchema }) query: ListContactsQuery,
  ) {
    return this.contacts.list(tenant, entityId, query);
  }

  @Get(':contactId')
  get(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('contactId', { schema: id }) contactId: string,
  ) {
    return this.contacts.get(tenant, entityId, contactId);
  }

  @Post()
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createContactSchema }) body: CreateContactInput,
  ) {
    return this.contacts.create(tenant, entityId, body);
  }

  @Patch(':contactId')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('contactId', { schema: id }) contactId: string,
    @Body({ schema: updateContactSchema }) body: UpdateContactInput,
  ) {
    return this.contacts.update(tenant, entityId, contactId, body);
  }
}

/** Builds the routes for one direction: /invoices (sales) or /bills (purchases). */
function invoiceController(
  path: string,
  direction: Direction,
  view: PermissionKey,
  manage: PermissionKey,
  /** Posting to the ledger: issuing, voiding and payments. Drafts need only `manage`. */
  issue: PermissionKey,
): Type<unknown> {
  @Controller(`legal-entities/:entityId/${path}`)
  class InvoiceRoutes {
    constructor(private readonly invoices: InvoicesService) {}

    @Get()
    @RequirePermissions(view)
    list(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Query({ schema: listInvoicesQuerySchema }) query: ListInvoicesQuery,
    ) {
      return this.invoices.list(tenant, entityId, direction, query);
    }

    @Get(':invoiceId')
    @RequirePermissions(view)
    get(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
    ) {
      return this.invoices.get(tenant, entityId, direction, invoiceId);
    }

    @Post()
    @RequirePermissions(manage)
    create(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Body({ schema: createInvoiceSchema }) body: CreateInvoiceInput,
    ) {
      return this.invoices.create(tenant, entityId, direction, body);
    }

    @Patch(':invoiceId')
    @RequirePermissions(manage)
    update(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
      @Body({ schema: updateInvoiceSchema }) body: UpdateInvoiceInput,
    ) {
      return this.invoices.updateDraft(tenant, entityId, direction, invoiceId, body);
    }

    @Delete(':invoiceId')
    @RequirePermissions(manage)
    @HttpCode(HttpStatus.NO_CONTENT)
    async remove(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
    ): Promise<void> {
      await this.invoices.deleteDraft(tenant, entityId, direction, invoiceId);
    }

    @Post(':invoiceId/issue')
    @RequirePermissions(issue)
    @HttpCode(HttpStatus.OK)
    issue(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
    ) {
      return this.invoices.issue(tenant, entityId, direction, invoiceId);
    }

    @Post(':invoiceId/void')
    @RequirePermissions(issue)
    @HttpCode(HttpStatus.OK)
    void(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
      @Body({ schema: voidInvoiceSchema }) body: VoidInvoiceInput,
    ) {
      return this.invoices.void(tenant, entityId, direction, invoiceId, body);
    }

    @Post(':invoiceId/payments')
    @RequirePermissions(issue)
    recordPayment(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
      @Body({ schema: recordPaymentSchema }) body: RecordPaymentInput,
    ) {
      return this.invoices.recordPayment(tenant, entityId, direction, invoiceId, body);
    }

    @Post(':invoiceId/payments/:paymentId/void')
    @RequirePermissions(issue)
    @HttpCode(HttpStatus.OK)
    voidPayment(
      @CurrentTenant() tenant: TenantRequestContext,
      @Param('entityId', { schema: id }) entityId: string,
      @Param('invoiceId', { schema: id }) invoiceId: string,
      @Param('paymentId', { schema: id }) paymentId: string,
    ) {
      return this.invoices.voidPayment(tenant, entityId, direction, invoiceId, paymentId);
    }
  }
  Object.defineProperty(InvoiceRoutes, 'name', {
    value: direction === 'SALES' ? 'SalesInvoicesController' : 'BillsController',
  });
  return InvoiceRoutes;
}

export const SalesInvoicesController = invoiceController(
  'invoices',
  'SALES',
  'receivables.view',
  'receivables.manage',
  'receivables.issue',
);
export const BillsController = invoiceController(
  'bills',
  'PURCHASE',
  'payables.view',
  'payables.manage',
  'payables.issue',
);
