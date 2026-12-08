import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChartOfAccountsService } from '../accounting/chart-of-accounts/chart-of-accounts.service.js';
import { PeriodsService } from '../accounting/periods/periods.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  canAccessEntity,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import type {
  CreateLegalEntityInput,
  UpdateLegalEntityInput,
} from './legal-entities.schemas.js';

const SELECT = {
  id: true,
  name: true,
  legalName: true,
  registrationNumber: true,
  taxId: true,
  countryCode: true,
  baseCurrency: true,
  fiscalYearStartMonth: true,
  isDefault: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class LegalEntitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chart: ChartOfAccountsService,
    private readonly periods: PeriodsService,
  ) {}

  /** Companies of the current organisation that the caller may open. */
  list(tenant: TenantRequestContext) {
    return this.prisma.withContext(tenant, (tx) =>
      tx.legalEntity.findMany({
        where: tenant.allEntities
          ? {}
          : { id: { in: [...tenant.legalEntityIds] } },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        select: SELECT,
      }),
    );
  }

  async create(tenant: TenantRequestContext, input: CreateLegalEntityInput) {
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const organisation = await tx.organisation.findUniqueOrThrow({
          where: { id: tenant.organisationId },
          select: { countryCode: true, baseCurrency: true },
        });
        const entity = await tx.legalEntity.create({
          data: {
            organisationId: tenant.organisationId,
            name: input.name,
            legalName: input.legalName,
            registrationNumber: input.registrationNumber,
            taxId: input.taxId,
            countryCode: input.countryCode ?? organisation.countryCode,
            baseCurrency: input.baseCurrency ?? organisation.baseCurrency,
            fiscalYearStartMonth: input.fiscalYearStartMonth,
          },
          select: SELECT,
        });

        // A member limited to some companies gets access to the one they create.
        if (!tenant.allEntities) {
          await tx.entityAccess.create({
            data: {
              organisationId: tenant.organisationId,
              membershipId: tenant.membershipId,
              legalEntityId: entity.id,
            },
          });
        }

        // Each company keeps its own books, starting from the default chart.
        await this.chart.seedDefaultChart(tx, tenant.organisationId, entity.id);
        await this.periods.ensureMonth(tx, tenant.organisationId, entity.id);
        return entity;
      });
    } catch (error) {
      throw this.mapUniqueName(error);
    }
  }

  async update(
    tenant: TenantRequestContext,
    id: string,
    input: UpdateLegalEntityInput,
  ) {
    if (!canAccessEntity(tenant, id)) throw this.notFound();
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        // RLS limits this to the current organisation: another organisation's id is "not found".
        const existing = await tx.legalEntity.findUnique({
          where: { id },
          select: { isDefault: true },
        });
        if (!existing) throw this.notFound();
        if (existing.isDefault && input.status === 'INACTIVE') {
          throw new BadRequestException(
            'The default company cannot be deactivated',
          );
        }
        return tx.legalEntity.update({
          where: { id },
          data: input,
          select: SELECT,
        });
      });
    } catch (error) {
      throw this.mapUniqueName(error);
    }
  }

  private mapUniqueName(error: unknown): unknown {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException(
        'A company with this name already exists in the organisation',
      );
    }
    return error;
  }

  private notFound(): NotFoundException {
    return new NotFoundException('Company not found');
  }
}
