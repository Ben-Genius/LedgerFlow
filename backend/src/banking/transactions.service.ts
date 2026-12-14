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
  CorrectTransactionInput,
  CreateTransactionInput,
  ImportRow,
  ImportTransactionsInput,
  ListTransactionsQuery,
  VoidTransactionInput,
} from './banking.schemas.js';

/** What a dry run or a refused import says about one row of the file. */
export interface ImportRowReport {
  line: number;
  /** Stop the import until fixed. */
  errors: string[];
  /** Allowed, but worth a look. */
  warnings: string[];
  /** A transaction already recorded on this account looks the same (date, amount, direction). */
  duplicateOf: { id: string; description: string; status: string } | null;
  /** The row's month is closed: it can be imported as a draft but not posted. */
  closedPeriod: boolean;
  /** An earlier row of the file is the other side of the same transfer: import only one of them. */
  transferPairOf: number | null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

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
      const id = await this.createWithin(tx, tenant, legalEntityId, input);
      if (input.post) await this.postWithin(tx, tenant, legalEntityId, id);
      return present(await this.load(tx, legalEntityId, id));
    });
  }

  /** Changes a draft; posted transactions are corrected instead, so the books keep their history. */
  update(tenant: TenantRequestContext, legalEntityId: string, id: string, input: CreateTransactionInput) {
    assertEntityAccess(tenant, legalEntityId);
    if (input.post && !tenant.permissions.has('transactions.post')) {
      throw new ForbiddenException('You may edit drafts but not post them; save it as a draft');
    }
    return this.run(tenant, async (tx) => {
      const t = await this.load(tx, legalEntityId, id);
      if (t.status !== 'DRAFT') {
        throw new ConflictException('Posted transactions cannot be edited; correct them instead, which voids and re-posts');
      }
      await this.validateAccounts(tx, legalEntityId, input);
      await tx.transaction.update({ where: { id }, data: transactionData(input) });
      if (input.post) await this.postWithin(tx, tenant, legalEntityId, id);
      return present(await this.load(tx, legalEntityId, id));
    });
  }

  /**
   * Corrects a posted transaction: voids it (reversing its journal) and posts the corrected copy,
   * both or neither. Returns the new transaction.
   */
  correct(tenant: TenantRequestContext, legalEntityId: string, id: string, input: CorrectTransactionInput) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const t = await this.load(tx, legalEntityId, id);
      if (t.status !== 'POSTED') {
        throw new ConflictException(
          t.status === 'DRAFT' ? 'Drafts are edited directly, not corrected' : 'This transaction is voided; record a new one instead',
        );
      }
      await this.voidWithin(tx, tenant, legalEntityId, t, { reason: `Corrected: ${input.reason}`.slice(0, 500), date: input.voidDate });
      const { reason: _reason, voidDate: _voidDate, ...fields } = input;
      const created = await this.createWithin(tx, tenant, legalEntityId, { ...fields, post: true });
      await this.postWithin(tx, tenant, legalEntityId, created);
      return present(await this.load(tx, legalEntityId, created));
    });
  }

  private async createWithin(tx: Tx, tenant: TenantRequestContext, legalEntityId: string, input: CreateTransactionInput) {
    await this.validateAccounts(tx, legalEntityId, input);
    const created = await tx.transaction.create({
      data: {
        organisationId: tenant.organisationId,
        legalEntityId,
        ...transactionData(input),
        createdByUserId: tenant.userId,
      },
      select: { id: true },
    });
    return created.id;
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
      await this.voidWithin(tx, tenant, legalEntityId, t, input);
      return present(await this.load(tx, legalEntityId, id));
    });
  }

  private async voidWithin(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    t: { id: string; description: string; journalEntry: { id: string } | null },
    input: VoidTransactionInput,
  ) {
    await this.journals.reverseWithin(tx, tenant, legalEntityId, t.journalEntry!.id, {
      entryDate: input.date,
      description: `Void: ${t.description}`.slice(0, 500),
    });
    await tx.transaction.update({
      where: { id: t.id },
      data: { status: 'VOIDED', voidedAt: new Date(), voidedByUserId: tenant.userId, voidReason: input.reason },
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

  /** Deletes many drafts at once; ids that are not drafts of this company are left alone and counted. */
  deleteMany(tenant: TenantRequestContext, legalEntityId: string, ids: string[]) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const unique = [...new Set(ids)];
      const { count } = await tx.transaction.deleteMany({
        where: { id: { in: unique }, legalEntityId, status: 'DRAFT' },
      });
      return { deleted: count, notDrafts: unique.length - count };
    });
  }

  /**
   * Imports rows of a bank, MoMo or cash statement into `financialAccountId` as drafts.
   * A dry run checks every row and saves nothing; a real run refuses the whole file while
   * any row has an error, so an import never lands half done.
   */
  importRows(tenant: TenantRequestContext, legalEntityId: string, input: ImportTransactionsInput) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const rows = input.rows.map((row) => ({ ...row, financialAccountId: row.financialAccountId ?? input.financialAccountId }));
      const reports = await this.checkImport(tx, legalEntityId, rows);
      const summary = {
        rows: input.rows.length,
        withErrors: reports.filter((r) => r.errors.length > 0).length,
        duplicates: reports.filter((r) => r.duplicateOf).length,
        inClosedPeriods: reports.filter((r) => r.closedPeriod).length,
        moneyIn: sum(rows.filter((r) => r.direction === 'IN')),
        moneyOut: sum(rows.filter((r) => r.direction === 'OUT')),
      };
      if (input.dryRun) return { dryRun: true, summary, rows: reports, created: 0, ids: [] as string[] };

      if (summary.withErrors > 0) {
        throw new BadRequestException({
          message: `Fix the ${summary.withErrors} row${summary.withErrors === 1 ? '' : 's'} with problems before importing`,
          rows: reports.filter((r) => r.errors.length > 0),
        });
      }
      const created = await tx.transaction.createManyAndReturn({
        data: rows.map((row) => ({
          organisationId: tenant.organisationId,
          legalEntityId,
          ...importedShape(row.financialAccountId!, row),
          transactionDate: parseIsoDate(row.transactionDate),
          description: row.description,
          reference: row.reference || null,
          counterparty: row.counterparty || null,
          amount: new Decimal(row.amount),
          createdByUserId: tenant.userId,
        })),
        select: { id: true },
      });
      return { dryRun: false, summary, rows: reports, created: created.length, ids: created.map((c) => c.id) };
    });
  }

  /**
   * Posts many drafts at once, oldest first. Drafts dated in a closed month are skipped and
   * reported rather than failing the rest; any other problem stops the whole batch.
   */
  postMany(tenant: TenantRequestContext, legalEntityId: string, ids: string[]) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const drafts = await tx.transaction.findMany({
        where: { id: { in: [...new Set(ids)] }, legalEntityId, status: 'DRAFT' },
        orderBy: [{ transactionDate: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, transactionDate: true },
      });
      const closed = await this.closedMonths(tx, legalEntityId, drafts.map((d) => formatIsoDate(d.transactionDate)));
      const skipped: { id: string; reason: string }[] = [];
      let posted = 0;
      for (const draft of drafts) {
        const day = formatIsoDate(draft.transactionDate);
        if (closed.has(day.slice(0, 7))) {
          skipped.push({ id: draft.id, reason: `${monthName(day)} is closed` });
          continue;
        }
        await this.postWithin(tx, tenant, legalEntityId, draft.id);
        posted += 1;
      }
      return { posted, skipped, notDrafts: ids.length - drafts.length };
    });
  }

  private async checkImport(
    tx: Tx,
    legalEntityId: string,
    rows: ImportRow[],
  ): Promise<ImportRowReport[]> {
    const unique = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];
    const [categories, others, projects, closed, existing] = await Promise.all([
      tx.ledgerAccount.findMany({
        where: { id: { in: unique(rows.map((r) => r.categoryAccountId)) }, legalEntityId },
        select: { id: true, isPostable: true, status: true, financialAccount: { select: { id: true } } },
      }),
      tx.financialAccount.findMany({
        where: { id: { in: unique(rows.flatMap((r) => [r.otherFinancialAccountId, r.financialAccountId])) }, legalEntityId },
        select: { id: true, status: true },
      }),
      tx.project.findMany({
        where: { id: { in: unique(rows.map((r) => r.projectId)) }, legalEntityId },
        select: { id: true, status: true, name: true },
      }),
      this.closedMonths(tx, legalEntityId, rows.map((r) => r.transactionDate)),
      tx.transaction.findMany({
        where: {
          legalEntityId,
          status: { not: 'VOIDED' },
          OR: [
            { financialAccountId: { in: unique(rows.map((r) => r.financialAccountId)) } },
            { toFinancialAccountId: { in: unique(rows.map((r) => r.financialAccountId)) } },
          ],
          transactionDate: { in: unique(rows.map((r) => r.transactionDate)).map(parseIsoDate) },
        },
        select: {
          id: true,
          type: true,
          status: true,
          description: true,
          transactionDate: true,
          amount: true,
          financialAccountId: true,
          toFinancialAccountId: true,
        },
      }),
    ]);
    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const otherById = new Map(others.map((o) => [o.id, o]));
    const projectById = new Map(projects.map((p) => [p.id, p]));
    // Existing transactions keyed by account, date, amount and direction as seen from that account.
    const seen = new Map<string, (typeof existing)[number]>();
    const key = (account: string, date: string, amount: string, direction: string) => `${account}|${date}|${amount}|${direction}`;
    for (const t of existing) {
      const date = formatIsoDate(t.transactionDate);
      const amount = t.amount.toFixed(2);
      if (t.type === 'TRANSFER') {
        seen.set(key(t.financialAccountId, date, amount, 'OUT'), t);
        if (t.toFinancialAccountId) seen.set(key(t.toFinancialAccountId, date, amount, 'IN'), t);
      } else {
        seen.set(key(t.financialAccountId, date, amount, t.type === 'INCOME' ? 'IN' : 'OUT'), t);
      }
    }
    // Transfers already in the file, so the other account's half of one is not imported twice.
    const transfersInFile = new Map<string, number>();

    return rows.map((row) => {
      const errors: string[] = [];
      const warnings: string[] = [];
      const accountId = row.financialAccountId;
      const own = accountId ? otherById.get(accountId) : undefined;
      if (!accountId) errors.push('Choose the account this row belongs to');
      else if (!own) errors.push('The account is not in this company');
      else if (own.status !== 'ACTIVE') errors.push('The account is archived and takes no new transactions');

      if (row.categoryAccountId && row.otherFinancialAccountId) {
        errors.push('Choose a category or a transfer account, not both');
      } else if (row.otherFinancialAccountId) {
        const other = otherById.get(row.otherFinancialAccountId);
        if (!other) errors.push('The transfer account is not in this company');
        else if (other.status !== 'ACTIVE') errors.push('The transfer account is archived');
        else if (other.id === accountId) errors.push('A transfer needs two different accounts');
        if (row.projectId) errors.push('Transfers belong to no project');
      } else if (row.categoryAccountId) {
        const category = categoryById.get(row.categoryAccountId);
        if (!category) errors.push('The category is not in this company’s chart of accounts');
        else if (!category.isPostable || category.status !== 'ACTIVE') errors.push('Choose an active category, not a header');
        else if (category.financialAccount) errors.push('That category is a bank, MoMo or cash account: record a transfer instead');
      } else {
        errors.push('Choose a category, or the account for a transfer');
      }
      if (row.projectId) {
        const project = projectById.get(row.projectId);
        if (!project) errors.push('The project is not in this company');
        else if (project.status !== 'ACTIVE') errors.push(`${project.name} is completed and takes no new postings`);
      }

      const amount = new Decimal(row.amount).toFixed(2);
      const match = accountId ? seen.get(key(accountId, row.transactionDate, amount, row.direction)) : undefined;
      if (match) warnings.push(`Looks already recorded: “${match.description}” (${match.status.toLowerCase()})`);
      let transferPairOf: number | null = null;
      if (accountId && row.otherFinancialAccountId) {
        const [from, to] = row.direction === 'OUT' ? [accountId, row.otherFinancialAccountId] : [row.otherFinancialAccountId, accountId];
        const transferKey = `${from}|${to}|${row.transactionDate}|${amount}`;
        const earlier = transfersInFile.get(transferKey);
        if (earlier !== undefined) {
          transferPairOf = earlier;
          warnings.push(`The same transfer as line ${earlier}, seen from the other account: import only one of them`);
        } else {
          transfersInFile.set(transferKey, row.line);
        }
      }
      const closedPeriod = closed.has(row.transactionDate.slice(0, 7));
      if (closedPeriod) {
        warnings.push(`${monthName(row.transactionDate)} is closed: it imports as a draft but cannot be posted until the month is reopened`);
      }
      return {
        line: row.line,
        errors,
        warnings,
        duplicateOf: match ? { id: match.id, description: match.description, status: match.status } : null,
        closedPeriod,
        transferPairOf,
      };
    });
  }

  /** "YYYY-MM" of every closed month touching the given ISO dates. */
  private async closedMonths(tx: Tx, legalEntityId: string, dates: string[]): Promise<Set<string>> {
    if (dates.length === 0) return new Set();
    const sorted = [...dates].sort();
    const periods = await tx.accountingPeriod.findMany({
      where: {
        legalEntityId,
        status: 'CLOSED',
        startDate: { lte: parseIsoDate(sorted.at(-1)!) },
        endDate: { gte: parseIsoDate(sorted[0]) },
      },
      select: { startDate: true },
    });
    return new Set(periods.map((p) => formatIsoDate(p.startDate).slice(0, 7)));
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

/** The type and accounts of an imported row, seen from the account the file belongs to. */
function importedShape(accountId: string, row: ImportRow) {
  if (row.otherFinancialAccountId) {
    return row.direction === 'OUT'
      ? { type: 'TRANSFER' as const, financialAccountId: accountId, toFinancialAccountId: row.otherFinancialAccountId }
      : { type: 'TRANSFER' as const, financialAccountId: row.otherFinancialAccountId, toFinancialAccountId: accountId };
  }
  return {
    type: row.direction === 'IN' ? ('INCOME' as const) : ('EXPENSE' as const),
    financialAccountId: accountId,
    categoryAccountId: row.categoryAccountId,
    projectId: row.projectId,
  };
}

/** The stored fields of a created or edited transaction; fields left out are cleared. */
function transactionData(input: CreateTransactionInput) {
  return {
    type: input.type,
    transactionDate: parseIsoDate(input.transactionDate),
    description: input.description,
    reference: input.reference ?? null,
    counterparty: input.counterparty ?? null,
    amount: new Decimal(input.amount),
    financialAccountId: input.financialAccountId,
    categoryAccountId: input.categoryAccountId ?? null,
    toFinancialAccountId: input.toFinancialAccountId ?? null,
    projectId: input.projectId ?? null,
  };
}

function sum(rows: ImportRow[]): string {
  return rows.reduce((total, row) => total.plus(row.amount), new Decimal(0)).toFixed(2);
}
