import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';
import type {
  CreateContactInput,
  ListContactsQuery,
  UpdateContactInput,
} from './invoicing.schemas.js';

const SELECT = {
  id: true,
  name: true,
  isCustomer: true,
  isSupplier: true,
  email: true,
  phone: true,
  taxId: true,
  address: true,
  paymentTermsDays: true,
  isArchived: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ContactSelect;

/** Customers need the receivables permissions and suppliers the payables ones. */
function assertMay(
  tenant: TenantRequestContext,
  action: 'view' | 'manage',
  roles: { isCustomer?: boolean; isSupplier?: boolean },
): void {
  const ok =
    (!roles.isCustomer || tenant.permissions.has(`receivables.${action}`)) &&
    (!roles.isSupplier || tenant.permissions.has(`payables.${action}`));
  if (!ok) throw new ForbiddenException('You do not have permission for this contact');
}

/** Customers and suppliers of one company. */
@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenant: TenantRequestContext, legalEntityId: string, query: ListContactsQuery) {
    assertEntityAccess(tenant, legalEntityId);
    const seeCustomers = tenant.permissions.has('receivables.view');
    const seeSuppliers = tenant.permissions.has('payables.view');
    if (!seeCustomers && !seeSuppliers) {
      throw new ForbiddenException('You do not have permission to view contacts');
    }
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const visible: Prisma.ContactWhereInput[] = [];
      if (seeCustomers && query.role !== 'supplier') visible.push({ isCustomer: true });
      if (seeSuppliers && query.role !== 'customer') visible.push({ isSupplier: true });
      return tx.contact.findMany({
        where: {
          legalEntityId,
          OR: visible.length ? visible : [{ id: { in: [] } }],
          ...(query.includeArchived ? {} : { isArchived: false }),
          ...(query.search && {
            name: { contains: query.search, mode: 'insensitive' },
          }),
        },
        orderBy: { name: 'asc' },
        select: SELECT,
      });
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const contact = await tx.contact.findFirst({
        where: { id, legalEntityId },
        select: SELECT,
      });
      if (!contact) throw new NotFoundException('Contact not found');
      assertMay(tenant, 'view', contact);
      return contact;
    });
  }

  async create(tenant: TenantRequestContext, legalEntityId: string, input: CreateContactInput) {
    assertEntityAccess(tenant, legalEntityId);
    assertMay(tenant, 'manage', input);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        await requireEntity(tx, legalEntityId);
        return tx.contact.create({
          data: { ...input, organisationId: tenant.organisationId, legalEntityId },
          select: SELECT,
        });
      });
    } catch (error) {
      throw mapUnique(error);
    }
  }

  async update(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    input: UpdateContactInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const existing = await tx.contact.findFirst({
          where: { id, legalEntityId },
          select: { isCustomer: true, isSupplier: true },
        });
        if (!existing) throw new NotFoundException('Contact not found');
        // Needs rights over the contact both as it is and as it will be.
        assertMay(tenant, 'manage', existing);
        assertMay(tenant, 'manage', input);
        if (
          !(input.isCustomer ?? existing.isCustomer) &&
          !(input.isSupplier ?? existing.isSupplier)
        ) {
          throw new BadRequestException('A contact is a customer, a supplier or both');
        }
        return tx.contact.update({ where: { id }, data: input, select: SELECT });
      });
    } catch (error) {
      throw mapUnique(error);
    }
  }
}

function mapUnique(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new ConflictException('A contact with this name already exists in this company');
  }
  return error;
}
