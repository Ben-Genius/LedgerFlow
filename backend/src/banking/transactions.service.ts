import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { JournalsService } from '../accounting/journals/journals.service.js';
import { formatIsoDate, parseIsoDate } from '../common/dates.js';
import { requireActiveProjects } from '../projects/project-scope.js';
import { ruleErrorToHttp } from '../common/db-errors.js';
import { Decimal } from '../common/money.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';
import type {
  CreateTransactionInput,
  ListTransactionsQuery,
  VoidTransactionInput,
} from './banking.schemas.js';

const account = { select: { id: true, name: true, kind: true } } as const;

const SELECT = {
  id: true,
  type: true,
  status: true,
  transactionDate: true,
  description: true,
  reference: true,
  counterparty: true,
  amount: true,
  financialAccount: account,
  toFinancialAccount: account,
  categoryAccount: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, code: true, name: true } },
  journalEntry: {
    select: { id: true, number: true, reversedBy: { select: { id: true, number: true } } },
  },
  createdByUserId: true,
  postedByUserId: true,
  postedAt: true,
  voidedByUserId: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TransactionSelect;

type Row = Prisma.TransactionGetPayload<{ select: typeof SELECT }>;

function present(t: Row) {
  return {
    id: t.id,
    type: t.type,
    status: t.status,
    transactionDate: formatIsoDate(t.transactionDate),
    description: t.description,
    reference: t.reference,
    counterparty: t.counterparty,
    amount: t.amount.toFixed(2),
    financialAccount: t.financialAccount,
    toFinancialAccount: t.toFinancialAccount,
    categoryAccount: t.categoryAccount,
    project: t.project,
    journal: t.journalEntry
      ? { id: t.journalEntry.id, number: t.journalEntry.number }
      : null,
    voidJournal: t.journalEntry?.reversedBy ?? null,
    createdByUserId: t.createdByUserId,
    postedByUserId: t.postedByUserId,
    postedAt: t.postedAt,
    voidedByUserId: t.voidedByUserId,
    voidedAt: t.voidedAt,
    voidReason: t.voidReason,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Money in, money out and transfers. A transaction is saved as a draft, then posted, which
 * creates and posts its journal; a posted one is corrected by voiding, which posts the reversal.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journals: JournalsService,
  ) {}

  list(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: ListTransactionsQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const where: Prisma.TransactionWhereInput = {
        legalEntityId,
        type: query.type,
        status: query.status,
        ...(query.financialAccountId && {
          OR: [
            { financialAccountId: query.financialAccountId },
            { toFinancialAccountId: query.financialAccountId },
          ],
        }),
        transactionDate: {
          gte: query.from ? parseIsoDate(query.from) : undefined,
          lte: query.to ? parseIsoDate(query.to) : undefined,
        },
      };
      const [total, rows] = await Promise.all([
        tx.transaction.count({ where }),
        tx.transaction.findMany({
          where,
          orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: SELECT,
        }),
      ]);
      return {
        items: rows.map(present),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) =>
      present(await this.load(tx, legalEntityId, id)),
    );
  }

  create(
    tenant: TenantRequestContext,
    legalEntityId: string,
    input: CreateTransactionInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    if (input.post && !tenant.permissions.has('transactions.post')) {
      throw new ForbiddenException(
        'You may record transactions but not post them; save it as a draft',
      );
    }
    return this.run(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      await this.validateAccounts(tx, legalEntityId, input);
      const created = await tx.transaction.create({
        data: {
          organisationId: tenant.organisationId,
          legalEntityId,
          type: input.type,
          transactionDate: parseIsoDate(input.transactionDate),
          description: input.description,
          reference: input.reference,
          counterparty: input.counterparty,
          amount: new Decimal(input.amount),
          financialAccountId: input.financialAccountId,
          categoryAccountId: input.categoryAccountId,
          toFinancialAccountId: input.toFinancialAccountId,
          projectId: input.projectId,
          createdByUserId: tenant.userId,
        },
        select: { id: true },
      });
      if (input.post) await this.postWithin(tx, tenant, legalEntityId, created.id);
      return present(await this.load(tx, legalEntityId, created.id));
    });
  }

  post(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.postWithin(tx, tenant, legalEntityId, id);
      return present(await this.load(tx, legalEntityId, id));
    });
  }

  void(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    input: VoidTransactionInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const t = await this.load(tx, legalEntityId, id);
      if (t.status === 'DRAFT') {
        throw new BadRequestException(
          'Drafts are not voided; delete the draft instead',
        );
      }
      if (t.status === 'VOIDED') {
        throw new ConflictException('This transaction is already voided');
      }
      await this.journals.reverseWithin(
        tx,
        tenant,
        legalEntityId,
        t.journalEntry!.id,
        {
          entryDate: input.date,
          description: `Void: ${t.description}`.slice(0, 500),
        },
      );
      await tx.transaction.update({
        where: { id },
        data: {
          status: 'VOIDED',
          voidedAt: new Date(),
          voidedByUserId: tenant.userId,
          voidReason: input.reason,
        },
      });
      return present(await this.load(tx, legalEntityId, id));
    });
  }

  deleteDraft(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const t = await this.load(tx, legalEntityId, id);
      if (t.status !== 'DRAFT') {
        throw new ConflictException(
          'Posted transactions cannot be deleted; void them instead',
        );
      }
      await tx.transaction.delete({ where: { id } });
    });
  }

  /** Builds, posts and links the journal, then marks the transaction posted. */
  private async postWithin(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
  ): Promise<void> {
    const t = await tx.transaction.findFirst({
      where: { id, legalEntityId },
      select: {
        status: true,
        type: true,
        transactionDate: true,
        description: true,
        reference: true,
        amount: true,
        categoryAccountId: true,
        financialAccountId: true,
        toFinancialAccountId: true,
        projectId: true,
        financialAccount: { select: { ledgerAccountId: true, currency: true, status: true } },
        toFinancialAccount: { select: { ledgerAccountId: true, status: true } },
      },
    });
    if (!t) throw new NotFoundException('Transaction not found');
    if (t.status !== 'DRAFT') {
      throw new ConflictException('This transaction is already posted');
    }
    if (
      t.financialAccount.status !== 'ACTIVE' ||
      (t.toFinancialAccount && t.toFinancialAccount.status !== 'ACTIVE')
    ) {
      throw new BadRequestException('Archived accounts cannot take new transactions');
    }

    const money = t.financialAccount.ledgerAccountId;
    const [debitAccount, creditAccount] =
      t.type === 'INCOME'
        ? [money, t.categoryAccountId!]
        : t.type === 'EXPENSE'
          ? [t.categoryAccountId!, money]
          : [t.toFinancialAccount!.ledgerAccountId, money];

    const journalId = await this.journals.postSystemJournal(
      tx,
      tenant,
      legalEntityId,
      {
        entryDate: t.transactionDate,
        description: t.description,
        reference: t.reference,
        source: 'TRANSACTION',
        sourceId: id,
        currency: t.financialAccount.currency,
        // The project tags the category side; the bank side belongs to no project.
        lines: [
          {
            accountId: debitAccount,
            debit: t.amount,
            projectId: t.type === 'EXPENSE' ? t.projectId : null,
          },
          {
            accountId: creditAccount,
            credit: t.amount,
            projectId: t.type === 'INCOME' ? t.projectId : null,
          },
        ],
      },
    );
    await tx.transaction.update({
      where: { id },
      data: {
        status: 'POSTED',
        journalEntryId: journalId,
        postedAt: new Date(),
        postedByUserId: tenant.userId,
      },
    });
  }

  private async validateAccounts(
    tx: Tx,
    legalEntityId: string,
    input: CreateTransactionInput,
  ): Promise<void> {
    await requireActiveProjects(tx, legalEntityId, [input.projectId]);
    const ids = [input.financialAccountId, input.toFinancialAccountId].filter(
      (x): x is string => Boolean(x),
    );
    const accounts = await tx.financialAccount.findMany({
      where: { id: { in: ids }, legalEntityId },
      select: { id: true, status: true },
    });
    if (accounts.length !== ids.length) {
      throw new BadRequestException('Account not found in this company');
    }
    if (accounts.some((a) => a.status !== 'ACTIVE')) {
      throw new BadRequestException('Archived accounts cannot take new transactions');
    }

    if (input.categoryAccountId) {
      const category = await tx.ledgerAccount.findFirst({
        where: { id: input.categoryAccountId, legalEntityId },
        select: { isPostable: true, status: true, financialAccount: { select: { id: true } } },
      });
      if (!category) {
        throw new BadRequestException('Category account not found in this company');
      }
      if (!category.isPostable || category.status !== 'ACTIVE') {
        throw new BadRequestException(
          'Choose an active account that takes postings, not a header',
        );
      }
      if (category.financialAccount) {
        throw new BadRequestException(
          'That is a bank, MoMo or cash account: record a transfer instead',
        );
      }
    }
  }

  private async load(tx: Tx, legalEntityId: string, id: string) {
    const t = await tx.transaction.findFirst({
      where: { id, legalEntityId },
      select: SELECT,
    });
    if (!t) throw new NotFoundException('Transaction not found');
    return t;
  }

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
