import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { formatIsoDate, parseIsoDate } from '../common/dates.js';
import { Decimal, moneyString } from '../common/money.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';

const isoDate = z.iso.date('Use a date like 2026-12-31');
const optionalMoney = moneyString.nullable().optional();

const fields = {
  code: z.string().trim().min(1, 'Give the project a code').max(30),
  name: z.string().trim().min(1, 'Name the project').max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  /** The customer the project is for. */
  contactId: z.uuid().nullable().optional(),
  startDate: isoDate.nullable().optional(),
  endDate: isoDate.nullable().optional(),
  contractValue: optionalMoney,
  budgetCost: optionalMoney,
};
const datesInOrder = (v: { startDate?: string | null; endDate?: string | null }) =>
  !v.startDate || !v.endDate || v.endDate >= v.startDate;
const datesMessage = { message: 'The end date cannot be before the start date', path: ['endDate'] };

export const createProjectSchema = z.object(fields).strict().refine(datesInOrder, datesMessage);
export const updateProjectSchema = z
  .object({
    ...fields,
    code: fields.code.optional(),
    name: fields.name.optional(),
    /** COMPLETED stops new postings to the project; ACTIVE reopens it. */
    status: z.enum(['ACTIVE', 'COMPLETED']).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change')
  .refine(datesInOrder, datesMessage);
export const listProjectsQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'COMPLETED']).optional(),
  search: z.string().trim().max(100).optional(),
});
export const projectReportQuerySchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, '"from" must be on or before "to"');

export type CreateProjectInput = z.output<typeof createProjectSchema>;
export type UpdateProjectInput = z.output<typeof updateProjectSchema>;
export type ListProjectsQuery = z.output<typeof listProjectsQuerySchema>;
export type ProjectReportQuery = z.output<typeof projectReportQuerySchema>;

const SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  status: true,
  startDate: true,
  endDate: true,
  contractValue: true,
  budgetCost: true,
  contact: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProjectSelect;

type Row = Prisma.ProjectGetPayload<{ select: typeof SELECT }>;
const ZERO = new Decimal(0);
const money = (d: Decimal | null) => (d == null ? null : d.toFixed(2));

/** Revenue, cost, profit and budget figures, all from posted journal lines. */
function figures(row: Row, revenue: Decimal, cost: Decimal) {
  const profit = revenue.minus(cost);
  return {
    revenue: revenue.toFixed(2),
    cost: cost.toFixed(2),
    profit: profit.toFixed(2),
    /** Profit as a percentage of revenue, to one place; null with no revenue. */
    marginPercent: revenue.isZero() ? null : profit.div(revenue).times(100).toFixed(1),
    contractValue: money(row.contractValue),
    /** Contract value not yet earned as revenue. */
    revenueRemaining: row.contractValue ? money(row.contractValue.minus(revenue)) : null,
    budgetCost: money(row.budgetCost),
    budgetRemaining: row.budgetCost ? money(row.budgetCost.minus(cost)) : null,
    budgetUsedPercent:
      row.budgetCost && !row.budgetCost.isZero()
        ? cost.div(row.budgetCost).times(100).toFixed(1)
        : null,
  };
}

function present(row: Row, revenue = ZERO, cost = ZERO) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    status: row.status,
    contact: row.contact,
    startDate: row.startDate ? formatIsoDate(row.startDate) : null,
    endDate: row.endDate ? formatIsoDate(row.endDate) : null,
    ...figures(row, revenue, cost),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Projects (jobs, contracts, sites) and their profit. Revenue is the net credit on REVENUE
 * accounts and cost the net debit on EXPENSE accounts, over posted lines tagged to the project.
 */
@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenant: TenantRequestContext, legalEntityId: string, query: ListProjectsQuery) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const rows = await tx.project.findMany({
        where: {
          legalEntityId,
          status: query.status,
          ...(query.search && {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }),
        },
        orderBy: { code: 'asc' },
        select: SELECT,
      });
      const totals = await this.totals(tx, legalEntityId);
      return rows.map((r) => {
        const t = totals.get(r.id);
        return present(r, t?.revenue, t?.cost);
      });
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const row = await this.load(tx, legalEntityId, id);
      const t = (await this.totals(tx, legalEntityId, id)).get(id);
      return present(row, t?.revenue, t?.cost);
    });
  }

  async create(tenant: TenantRequestContext, legalEntityId: string, input: CreateProjectInput) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        await requireEntity(tx, legalEntityId);
        await this.checkContact(tx, legalEntityId, input.contactId);
        const row = await tx.project.create({
          data: {
            organisationId: tenant.organisationId,
            legalEntityId,
            ...this.data(input),
          },
          select: SELECT,
        });
        return present(row);
      });
    } catch (error) {
      throw mapUnique(error);
    }
  }

  async update(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    input: UpdateProjectInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const current = await this.load(tx, legalEntityId, id);
        await this.checkContact(tx, legalEntityId, input.contactId);
        const start = input.startDate !== undefined ? input.startDate : current.startDate && formatIsoDate(current.startDate);
        const end = input.endDate !== undefined ? input.endDate : current.endDate && formatIsoDate(current.endDate);
        if (start && end && end < start) {
          throw new BadRequestException('The end date cannot be before the start date');
        }
        const row = await tx.project.update({
          where: { id },
          data: { ...this.data(input), status: input.status },
          select: SELECT,
        });
        const t = (await this.totals(tx, legalEntityId, id)).get(id);
        return present(row, t?.revenue, t?.cost);
      });
    } catch (error) {
      throw mapUnique(error);
    }
  }

  /** Project profit and loss by account, for a date range (all time by default). */
  profitAndLoss(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    query: ProjectReportQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const project = await this.load(tx, legalEntityId, id);
      const rows = await tx.$queryRaw<
        { id: string; code: string; name: string; type: string; amount: string }[]
      >`
        SELECT a.id, a.code, a.name, a.type::text AS type,
               (CASE WHEN a.type = 'REVENUE' THEN SUM(l.credit - l.debit)
                     ELSE SUM(l.debit - l.credit) END)::text AS amount
        FROM journal_lines l
        JOIN journal_entries e ON e.id = l.journal_entry_id
        JOIN chart_of_accounts a ON a.id = l.account_id
        WHERE l.legal_entity_id = ${legalEntityId}::uuid
          AND l.project_id = ${id}::uuid
          AND e.status = 'POSTED'
          AND a.type IN ('REVENUE', 'EXPENSE')
          AND (${query.from ?? null}::date IS NULL OR e.entry_date >= ${query.from ?? null}::date)
          AND (${query.to ?? null}::date IS NULL OR e.entry_date <= ${query.to ?? null}::date)
        GROUP BY a.id
        ORDER BY a.code`;

      const section = (type: string) =>
        rows
          .filter((r) => r.type === type && !new Decimal(r.amount).isZero())
          .map((r) => ({
            accountId: r.id,
            code: r.code,
            name: r.name,
            amount: new Decimal(r.amount).toFixed(2),
          }));
      const sum = (type: string) =>
        rows
          .filter((r) => r.type === type)
          .reduce((t, r) => t.plus(r.amount), new Decimal(0));

      return {
        project: { id: project.id, code: project.code, name: project.name, status: project.status },
        from: query.from ?? null,
        to: query.to ?? null,
        revenueByAccount: section('REVENUE'),
        costsByAccount: section('EXPENSE'),
        ...figures(project, sum('REVENUE'), sum('EXPENSE')),
      };
    });
  }

  /** Revenue and cost per project from posted lines (one query for all, or one project). */
  private async totals(tx: Tx, legalEntityId: string, projectId?: string) {
    const rows = await tx.$queryRaw<{ project_id: string; revenue: string; cost: string }[]>`
      SELECT l.project_id,
             COALESCE(SUM(l.credit - l.debit) FILTER (WHERE a.type = 'REVENUE'), 0)::text AS revenue,
             COALESCE(SUM(l.debit - l.credit) FILTER (WHERE a.type = 'EXPENSE'), 0)::text AS cost
      FROM journal_lines l
      JOIN journal_entries e ON e.id = l.journal_entry_id
      JOIN chart_of_accounts a ON a.id = l.account_id
      WHERE l.legal_entity_id = ${legalEntityId}::uuid
        AND l.project_id IS NOT NULL
        AND (${projectId ?? null}::uuid IS NULL OR l.project_id = ${projectId ?? null}::uuid)
        AND e.status = 'POSTED'
      GROUP BY l.project_id`;
    return new Map(
      rows.map((r) => [r.project_id, { revenue: new Decimal(r.revenue), cost: new Decimal(r.cost) }]),
    );
  }

  private data(input: Partial<CreateProjectInput>) {
    const date = (v: string | null | undefined) =>
      v === undefined ? undefined : v === null ? null : parseIsoDate(v);
    const amount = (v: string | null | undefined) =>
      v === undefined ? undefined : v === null ? null : new Decimal(v);
    return {
      code: input.code!,
      name: input.name!,
      description: input.description,
      contactId: input.contactId,
      startDate: date(input.startDate),
      endDate: date(input.endDate),
      contractValue: amount(input.contractValue),
      budgetCost: amount(input.budgetCost),
    };
  }

  private async checkContact(tx: Tx, legalEntityId: string, contactId?: string | null) {
    if (!contactId) return;
    const contact = await tx.contact.findFirst({
      where: { id: contactId, legalEntityId },
      select: { isCustomer: true },
    });
    if (!contact) throw new BadRequestException('Contact not found in this company');
    if (!contact.isCustomer) throw new BadRequestException('The project contact must be a customer');
  }

  private async load(tx: Tx, legalEntityId: string, id: string) {
    const row = await tx.project.findFirst({ where: { id, legalEntityId }, select: SELECT });
    if (!row) throw new NotFoundException('Project not found');
    return row;
  }
}

function mapUnique(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new ConflictException('A project with this code already exists in this company');
  }
  return error;
}
