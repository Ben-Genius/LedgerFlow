import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { formatIsoDate, parseIsoDate } from '../../common/dates.js';
import { ruleErrorToHttp } from '../../common/db-errors.js';
import { Decimal, formatMoney } from '../../common/money.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import type { TenantRequestContext } from '../../tenancy/tenant.decorators.js';
import { requireActiveProjects } from '../../projects/project-scope.js';
import { assertEntityAccess, requireEntity } from '../entity-scope.js';
import type {
  CreateJournalInput,
  JournalLineInput,
  ListJournalsQuery,
  ReverseJournalInput,
  UpdateJournalInput,
} from './journals.schemas.js';

const DETAIL_SELECT = {
  id: true,
  number: true,
  entryDate: true,
  description: true,
  reference: true,
  status: true,
  source: true,
  sourceId: true,
  currency: true,
  totalDebit: true,
  totalCredit: true,
  periodId: true,
  createdByUserId: true,
  postedByUserId: true,
  postedAt: true,
  createdAt: true,
  updatedAt: true,
  reversalOf: { select: { id: true, number: true } },
  reversedBy: { select: { id: true, number: true } },
  lines: {
    orderBy: { lineNumber: 'asc' },
    select: {
      id: true,
      lineNumber: true,
      accountId: true,
      description: true,
      debit: true,
      credit: true,
      projectId: true,
      account: { select: { code: true, name: true } },
    },
  },
} satisfies Prisma.JournalEntrySelect;

type JournalDetail = Prisma.JournalEntryGetPayload<{
  select: typeof DETAIL_SELECT;
}>;

function sumLines(lines: { debit: Decimal; credit: Decimal }[]) {
  return lines.reduce(
    (t, l) => ({
      debit: t.debit.plus(l.debit),
      credit: t.credit.plus(l.credit),
    }),
    { debit: new Decimal(0), credit: new Decimal(0) },
  );
}

function presentDetail(j: JournalDetail) {
  // Drafts have no stored totals yet; work them out from the lines (in Decimal, never floats).
  const totals = j.totalDebit
    ? { debit: j.totalDebit, credit: j.totalCredit! }
    : sumLines(j.lines);
  return {
    id: j.id,
    number: j.number,
    entryDate: formatIsoDate(j.entryDate),
    description: j.description,
    reference: j.reference,
    status: j.status,
    source: j.source,
    sourceId: j.sourceId,
    currency: j.currency,
    totalDebit: formatMoney(totals.debit),
    totalCredit: formatMoney(totals.credit),
    balanced: totals.debit.eq(totals.credit),
    periodId: j.periodId,
    reversalOf: j.reversalOf,
    reversedBy: j.reversedBy,
    createdByUserId: j.createdByUserId,
    postedByUserId: j.postedByUserId,
    postedAt: j.postedAt,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
    lines: j.lines.map((l) => ({
      id: l.id,
      lineNumber: l.lineNumber,
      accountId: l.accountId,
      accountCode: l.account.code,
      accountName: l.account.name,
      description: l.description,
      debit: formatMoney(l.debit),
      credit: formatMoney(l.credit),
      projectId: l.projectId,
    })),
  };
}

/**
 * Journal entries. The app handles drafts; the database decides whether a journal may be
 * posted (balance, accounts, open period), numbers it and then keeps it unchanged forever.
 */
@Injectable()
export class JournalsService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: ListJournalsQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const where: Prisma.JournalEntryWhereInput = {
        legalEntityId,
        status: query.status,
        entryDate: {
          gte: query.from ? parseIsoDate(query.from) : undefined,
          lte: query.to ? parseIsoDate(query.to) : undefined,
        },
      };
      const [total, rows] = await Promise.all([
        tx.journalEntry.count({ where }),
        tx.journalEntry.findMany({
          where,
          orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true,
            number: true,
            entryDate: true,
            description: true,
            reference: true,
            status: true,
            source: true,
            totalDebit: true,
            reversalOfId: true,
            reversedBy: { select: { id: true } },
          },
        }),
      ]);

      // Totals of drafts come from their lines, summed by the database.
      const draftIds = rows.filter((r) => !r.totalDebit).map((r) => r.id);
      const draftSums = draftIds.length
        ? await tx.journalLine.groupBy({
            by: ['journalEntryId'],
            where: { journalEntryId: { in: draftIds } },
            _sum: { debit: true },
          })
        : [];
      const draftTotal = new Map(
        draftSums.map((s) => [s.journalEntryId, s._sum.debit]),
      );

      return {
        page: query.page,
        pageSize: query.pageSize,
        total,
        items: rows.map((r) => ({
          id: r.id,
          number: r.number,
          entryDate: formatIsoDate(r.entryDate),
          description: r.description,
          reference: r.reference,
          status: r.status,
          source: r.source,
          total: formatMoney(
            r.totalDebit ?? draftTotal.get(r.id) ?? new Decimal(0),
          ),
          isReversal: r.reversalOfId !== null,
          isReversed: r.reversedBy !== null,
        })),
      };
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, journalId: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) =>
      presentDetail(await this.load(tx, legalEntityId, journalId)),
    );
  }

  create(
    tenant: TenantRequestContext,
    legalEntityId: string,
    input: CreateJournalInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const entity = await requireEntity(tx, legalEntityId);
      await this.assertAccountsBelong(tx, legalEntityId, input.lines);
      const journal = await tx.journalEntry.create({
        data: {
          organisationId: tenant.organisationId,
          legalEntityId,
          entryDate: parseIsoDate(input.entryDate),
          description: input.description,
          reference: input.reference,
          currency: entity.baseCurrency,
          source: 'MANUAL',
          createdByUserId: tenant.userId,
        },
        select: { id: true },
      });
      await tx.journalLine.createMany({
        data: this.lineData(tenant, legalEntityId, journal.id, input.lines),
      });
      if (input.post) await this.postDraft(tx, journal.id);
      return presentDetail(await this.load(tx, legalEntityId, journal.id));
    });
  }

  updateDraft(
    tenant: TenantRequestContext,
    legalEntityId: string,
    journalId: string,
    input: UpdateJournalInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.requireDraft(tx, legalEntityId, journalId);
      if (input.lines) {
        await this.assertAccountsBelong(tx, legalEntityId, input.lines);
        await tx.journalLine.deleteMany({
          where: { journalEntryId: journalId },
        });
      }
      await tx.journalEntry.update({
        where: { id: journalId },
        data: {
          entryDate: input.entryDate
            ? parseIsoDate(input.entryDate)
            : undefined,
          description: input.description,
          reference: input.reference,
        },
      });
      if (input.lines) {
        await tx.journalLine.createMany({
          data: this.lineData(tenant, legalEntityId, journalId, input.lines),
        });
      }
      return presentDetail(await this.load(tx, legalEntityId, journalId));
    });
  }

  deleteDraft(
    tenant: TenantRequestContext,
    legalEntityId: string,
    journalId: string,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.requireDraft(tx, legalEntityId, journalId);
      await tx.journalEntry.delete({ where: { id: journalId } });
    });
  }

  post(tenant: TenantRequestContext, legalEntityId: string, journalId: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.requireDraft(tx, legalEntityId, journalId);
      await this.postDraft(tx, journalId);
      return presentDetail(await this.load(tx, legalEntityId, journalId));
    });
  }

  /** Posts a mirror-image journal that cancels the original (PRD §7.3 rule 5). */
  reverse(
    tenant: TenantRequestContext,
    legalEntityId: string,
    journalId: string,
    input: ReverseJournalInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const id = await this.reverseWithin(
        tx,
        tenant,
        legalEntityId,
        journalId,
        input,
      );
      return presentDetail(await this.load(tx, legalEntityId, id));
    });
  }

  /**
   * Posts the reversal of a posted journal inside the caller's transaction and returns its id.
   * Used by the reverse route and by modules that void their own records.
   */
  async reverseWithin(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    journalId: string,
    input: ReverseJournalInput,
  ): Promise<string> {
    const original = await this.load(tx, legalEntityId, journalId);
    if (original.status !== 'POSTED') {
      throw new BadRequestException(
        'Only posted journals can be reversed; edit or delete the draft instead',
      );
    }
    if (original.reversalOf) {
      throw new BadRequestException(
        'A reversal cannot itself be reversed; post a new journal instead',
      );
    }
    if (original.reversedBy) {
      throw new ConflictException(
        `This journal was already reversed by ${original.reversedBy.number}`,
      );
    }

    const reversal = await tx.journalEntry.create({
      data: {
        organisationId: tenant.organisationId,
        legalEntityId,
        entryDate: input.entryDate
          ? parseIsoDate(input.entryDate)
          : original.entryDate,
        description:
          input.description ??
          `Reversal of ${original.number}: ${original.description}`.slice(
            0,
            500,
          ),
        reference: original.reference,
        currency: original.currency,
        source: 'REVERSAL',
        reversalOfId: original.id,
        createdByUserId: tenant.userId,
      },
      select: { id: true },
    });
    await tx.journalLine.createMany({
      data: original.lines.map((l) => ({
        organisationId: tenant.organisationId,
        legalEntityId,
        journalEntryId: reversal.id,
        lineNumber: l.lineNumber,
        accountId: l.accountId,
        description: l.description,
        debit: l.credit,
        credit: l.debit,
        projectId: l.projectId,
      })),
    });
    await this.postDraft(tx, reversal.id);
    return reversal.id;
  }

  /**
   * Creates and posts a journal generated by LedgerFlow itself (opening balances, transactions)
   * inside the caller's transaction. The database applies the same checks as for manual ones.
   */
  async postSystemJournal(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    input: {
      entryDate: Date;
      description: string;
      reference?: string | null;
      source:
        | 'OPENING_BALANCE'
        | 'TRANSACTION'
        | 'SYSTEM'
        | 'INVOICE'
        | 'INVOICE_PAYMENT';
      sourceId: string;
      currency: string;
      lines: {
        accountId: string;
        debit?: Decimal;
        credit?: Decimal;
        description?: string | null;
        projectId?: string | null;
      }[];
    },
  ): Promise<string> {
    const journal = await tx.journalEntry.create({
      data: {
        organisationId: tenant.organisationId,
        legalEntityId,
        entryDate: input.entryDate,
        description: input.description.slice(0, 500),
        reference: input.reference,
        currency: input.currency,
        source: input.source,
        sourceId: input.sourceId,
        createdByUserId: tenant.userId,
      },
      select: { id: true },
    });
    await tx.journalLine.createMany({
      data: input.lines.map((l, index) => ({
        organisationId: tenant.organisationId,
        legalEntityId,
        journalEntryId: journal.id,
        lineNumber: index + 1,
        accountId: l.accountId,
        description: l.description,
        debit: l.debit ?? new Decimal(0),
        credit: l.credit ?? new Decimal(0),
        projectId: l.projectId,
      })),
    });
    await this.postDraft(tx, journal.id);
    return journal.id;
  }

  /** Setting POSTED fires the database checks; see migration "journals". */
  private async postDraft(tx: Tx, journalId: string): Promise<void> {
    await tx.journalEntry.update({
      where: { id: journalId },
      data: { status: 'POSTED' },
    });
  }

  private lineData(
    tenant: TenantRequestContext,
    legalEntityId: string,
    journalEntryId: string,
    lines: JournalLineInput[],
  ) {
    return lines.map((l, index) => ({
      organisationId: tenant.organisationId,
      legalEntityId,
      journalEntryId,
      lineNumber: index + 1,
      accountId: l.accountId,
      description: l.description,
      debit: new Decimal(l.debit ?? '0'),
      credit: new Decimal(l.credit ?? '0'),
      projectId: l.projectId,
    }));
  }

  private async assertAccountsBelong(
    tx: Tx,
    legalEntityId: string,
    lines: JournalLineInput[],
  ): Promise<void> {
    const ids = [...new Set(lines.map((l) => l.accountId))];
    const found = await tx.ledgerAccount.findMany({
      where: { id: { in: ids }, legalEntityId },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException(
        'One or more accounts do not belong to this company',
      );
    }
    await requireActiveProjects(
      tx,
      legalEntityId,
      lines.map((l) => l.projectId),
    );
  }

  private async load(
    tx: Tx,
    legalEntityId: string,
    journalId: string,
  ): Promise<JournalDetail> {
    const journal = await tx.journalEntry.findFirst({
      where: { id: journalId, legalEntityId },
      select: DETAIL_SELECT,
    });
    if (!journal) throw new NotFoundException('Journal not found');
    return journal;
  }

  private async requireDraft(
    tx: Tx,
    legalEntityId: string,
    journalId: string,
  ): Promise<void> {
    const journal = await tx.journalEntry.findFirst({
      where: { id: journalId, legalEntityId },
      select: { status: true },
    });
    if (!journal) throw new NotFoundException('Journal not found');
    if (journal.status !== 'DRAFT') {
      throw new ConflictException(
        'Posted journals cannot be changed or deleted; post a reversal instead',
      );
    }
  }

  /** Runs in a tenant transaction and turns database rule violations into 400s. */
  private async run<T>(
    tenant: TenantRequestContext,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.withContext(tenant, fn);
    } catch (error) {
      throw ruleErrorToHttp(error);
    }
  }
}
