import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { formatIsoDate, monthBounds } from '../../common/dates.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import type { TenantRequestContext } from '../../tenancy/tenant.decorators.js';
import { assertEntityAccess, requireEntity } from '../entity-scope.js';

const SELECT = {
  id: true,
  startDate: true,
  endDate: true,
  status: true,
  closedAt: true,
  closedByUserId: true,
  _count: { select: { journalEntries: true } },
} as const;

type PeriodRow = {
  id: string;
  startDate: Date;
  endDate: Date;
  status: 'OPEN' | 'CLOSED';
  closedAt: Date | null;
  closedByUserId: string | null;
  _count: { journalEntries: number };
};

function present(p: PeriodRow) {
  return {
    id: p.id,
    name: p.startDate.toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
    startDate: formatIsoDate(p.startDate),
    endDate: formatIsoDate(p.endDate),
    status: p.status,
    closedAt: p.closedAt,
    closedByUserId: p.closedByUserId,
    postedJournals: p._count.journalEntries,
  };
}

/**
 * Monthly accounting periods. Periods are also created automatically by the database when a
 * journal is posted into a month that has none (app.period_for).
 */
@Injectable()
export class PeriodsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates the OPEN period for the month containing `date`, if missing. */
  async ensureMonth(
    tx: Tx,
    organisationId: string,
    legalEntityId: string,
    date = new Date(),
  ): Promise<void> {
    const { start, end } = monthBounds(date);
    await tx.accountingPeriod.createMany({
      data: [{ organisationId, legalEntityId, startDate: start, endDate: end }],
      skipDuplicates: true,
    });
  }

  list(tenant: TenantRequestContext, legalEntityId: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const rows = await tx.accountingPeriod.findMany({
        where: { legalEntityId },
        orderBy: { startDate: 'desc' },
        select: SELECT,
      });
      return rows.map(present);
    });
  }

  close(tenant: TenantRequestContext, legalEntityId: string, periodId: string) {
    return this.setStatus(tenant, legalEntityId, periodId, 'CLOSED');
  }

  reopen(
    tenant: TenantRequestContext,
    legalEntityId: string,
    periodId: string,
  ) {
    return this.setStatus(tenant, legalEntityId, periodId, 'OPEN');
  }

  private setStatus(
    tenant: TenantRequestContext,
    legalEntityId: string,
    periodId: string,
    status: 'OPEN' | 'CLOSED',
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const period = await tx.accountingPeriod.findFirst({
        where: { id: periodId, legalEntityId },
        select: { status: true },
      });
      if (!period) throw new NotFoundException('Period not found');
      if (period.status === status) {
        throw new BadRequestException(
          status === 'CLOSED'
            ? 'This period is already closed'
            : 'This period is already open',
        );
      }
      const row = await tx.accountingPeriod.update({
        where: { id: periodId },
        data:
          status === 'CLOSED'
            ? { status, closedAt: new Date(), closedByUserId: tenant.userId }
            : { status, closedAt: null, closedByUserId: null },
        select: SELECT,
      });
      return present(row);
    });
  }
}
