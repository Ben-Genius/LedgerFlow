import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { JournalsService } from '../accounting/journals/journals.service.js';
import { formatIsoDate, parseIsoDate } from '../common/dates.js';
import { ruleErrorToHttp } from '../common/db-errors.js';
import { Decimal } from '../common/money.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';
import type {
  CreateFinancialAccountInput,
  ListFinancialAccountsQuery,
  SetOpeningBalanceInput,
  UpdateFinancialAccountInput,
} from './banking.schemas.js';

/** Where each kind of account sits in the chart (found by systemKey, never by code). */
const HEADER_KEY = {
  BANK: 'bank_header',
  MOBILE_MONEY: 'mobile_money_header',
  CASH: 'cash_header',
} as const;

const SELECT = {
  id: true,
  name: true,
  kind: true,
  institution: true,
  accountNumber: true,
  currency: true,
  status: true,
  ledgerAccountId: true,
  ledgerAccount: { select: { code: true } },
  openingBalanceLockedAt: true,
  openingBalanceLockedBy: { select: { fullName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.FinancialAccountSelect;

type Row = Prisma.FinancialAccountGetPayload<{ select: typeof SELECT }>;

/** Sum of posted lines per ledger account: the balance, in debit-positive terms. */
export async function ledgerBalances(
  tx: Tx,
  ledgerAccountIds: string[],
): Promise<Map<string, Decimal>> {
  if (ledgerAccountIds.length === 0) return new Map();
  const sums = await tx.journalLine.groupBy({
    by: ['accountId'],
    where: {
      accountId: { in: ledgerAccountIds },
      journalEntry: { status: 'POSTED' },
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(
    sums.map((s) => [
      s.accountId,
      new Decimal(s._sum.debit ?? 0).minus(s._sum.credit ?? 0),
    ]),
  );
}

interface Opening {
  journalId: string;
  number: string | null;
  amount: Decimal;
  date: Date;
}

/** The live (posted, not reversed) opening-balance journal of each account, keyed by account id. */
async function openingJournals(tx: Tx, rows: Row[]): Promise<Map<string, Opening>> {
  if (rows.length === 0) return new Map();
  const ledgerOf = new Map(rows.map((r) => [r.id, r.ledgerAccountId]));
  const journals = await tx.journalEntry.findMany({
    where: {
      source: 'OPENING_BALANCE',
      sourceId: { in: rows.map((r) => r.id) },
      status: 'POSTED',
      reversedBy: null,
    },
    select: {
      id: true,
      number: true,
      entryDate: true,
      sourceId: true,
      lines: { select: { accountId: true, debit: true, credit: true } },
    },
  });
  const result = new Map<string, Opening>();
  for (const j of journals) {
    const ledger = ledgerOf.get(j.sourceId!);
    const amount = j.lines
      .filter((l) => l.accountId === ledger)
      .reduce((sum, l) => sum.plus(l.debit).minus(l.credit), new Decimal(0));
    result.set(j.sourceId!, { journalId: j.id, number: j.number, amount, date: j.entryDate });
  }
  return result;
}

function present(row: Row, balance: Decimal | undefined, opening?: Opening) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    institution: row.institution,
    accountNumber: row.accountNumber,
    currency: row.currency,
    status: row.status,
    ledgerAccountId: row.ledgerAccountId,
    ledgerAccountCode: row.ledgerAccount.code,
    /** From posted journals; negative means overdrawn. */
    balance: (balance ?? new Decimal(0)).toFixed(2),
    openingBalance: opening
      ? {
          amount: opening.amount.toFixed(2),
          date: formatIsoDate(opening.date),
          journalId: opening.journalId,
          journalNumber: opening.number,
        }
      : null,
    /** Once locked, the opening balance can never change again. */
    openingBalanceLocked: row.openingBalanceLockedAt !== null,
    openingBalanceLockedAt: row.openingBalanceLockedAt,
    openingBalanceLockedBy: row.openingBalanceLockedBy?.fullName ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Bank accounts, mobile money wallets and cash floats. Each owns a ledger account under the
 * matching header, so its balance is always the ledger's figure.
 */
@Injectable()
export class FinancialAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journals: JournalsService,
  ) {}

  list(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: ListFinancialAccountsQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const rows = await tx.financialAccount.findMany({
        where: {
          legalEntityId,
          ...(query.includeArchived ? {} : { status: 'ACTIVE' }),
        },
        orderBy: [{ kind: 'asc' }, { name: 'asc' }],
        select: SELECT,
      });
      const [balances, openings] = await Promise.all([
        ledgerBalances(tx, rows.map((r) => r.ledgerAccountId)),
        openingJournals(tx, rows),
      ]);
      return rows.map((r) => present(r, balances.get(r.ledgerAccountId), openings.get(r.id)));
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const row = await this.load(tx, legalEntityId, id);
      return this.presentOne(tx, row);
    });
  }

  async create(
    tenant: TenantRequestContext,
    legalEntityId: string,
    input: CreateFinancialAccountInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const entity = await requireEntity(tx, legalEntityId);
        const header = await tx.ledgerAccount.findFirst({
          where: { legalEntityId, systemKey: HEADER_KEY[input.kind] },
          select: { id: true, code: true },
        });
        if (!header) {
          throw new BadRequestException(
            'The chart of accounts has no header for this kind of account',
          );
        }

        // Children of header 1120 are numbered 1120-01, 1120-02, ... so they never clash
        // with the company's own four-digit codes and sort right under their header.
        const siblings = await tx.ledgerAccount.findMany({
          where: { legalEntityId, code: { startsWith: `${header.code}-` } },
          select: { code: true },
        });
        const next =
          Math.max(
            0,
            ...siblings.map((s) => Number(s.code.slice(header.code.length + 1)) || 0),
          ) + 1;

        const ledger = await tx.ledgerAccount.create({
          data: {
            organisationId: tenant.organisationId,
            legalEntityId,
            code: `${header.code}-${String(next).padStart(2, '0')}`,
            name: input.name,
            type: 'ASSET',
            normalBalance: 'DEBIT',
            parentId: header.id,
            isPostable: true,
          },
          select: { id: true },
        });

        const account = await tx.financialAccount.create({
          data: {
            organisationId: tenant.organisationId,
            legalEntityId,
            name: input.name,
            kind: input.kind,
            institution: input.institution,
            accountNumber: input.accountNumber,
            currency: entity.baseCurrency,
            ledgerAccountId: ledger.id,
          },
          select: SELECT,
        });

        if (input.openingBalance) {
          await this.postOpening(tx, tenant, legalEntityId, account, entity.baseCurrency, {
            amount: new Decimal(input.openingBalance.amount),
            date: input.openingBalance.date,
          });
        }
        return this.presentOne(tx, account);
      });
    } catch (error) {
      throw this.mapErrors(error);
    }
  }

  async update(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    input: UpdateFinancialAccountInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const existing = await this.load(tx, legalEntityId, id);
        const row = await tx.financialAccount.update({
          where: { id: existing.id },
          data: input,
          select: SELECT,
        });
        // Keep the ledger account in step. Archiving it is refused by the database while it
        // still holds a balance.
        if (input.name !== undefined || input.status !== undefined) {
          await tx.ledgerAccount.update({
            where: { id: existing.ledgerAccountId },
            data: { name: input.name, status: input.status },
          });
        }
        return this.presentOne(tx, row);
      });
    } catch (error) {
      throw this.mapErrors(error);
    }
  }

  /**
   * Replaces the opening balance while it is unlocked. Posted journals never change, so the
   * current opening journal is reversed (on its own date) and a new one posted; both stay in
   * the ledger and the audit history. An amount of "0" just removes the opening balance.
   */
  async setOpeningBalance(
    tenant: TenantRequestContext,
    legalEntityId: string,
    id: string,
    input: SetOpeningBalanceInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const entity = await requireEntity(tx, legalEntityId);
        const account = await this.load(tx, legalEntityId, id);
        if (account.openingBalanceLockedAt) {
          throw new ConflictException('The opening balance of this account is locked');
        }
        const amount = new Decimal(input.amount);
        const current = (await openingJournals(tx, [account])).get(account.id);
        if (current && current.amount.eq(amount) && formatIsoDate(current.date) === input.date) {
          throw new BadRequestException('The opening balance already has this amount and date');
        }
        if (!current && amount.isZero()) {
          throw new BadRequestException('This account has no opening balance to remove');
        }
        if (current) {
          await this.journals.reverseWithin(tx, tenant, legalEntityId, current.journalId, {
            description: `Opening balance replaced: ${account.name} (${input.reason})`.slice(0, 500),
          });
        }
        if (!amount.isZero()) {
          await this.postOpening(tx, tenant, legalEntityId, account, entity.baseCurrency, {
            amount,
            date: input.date,
            reason: input.reason,
          });
        }
        return this.presentOne(tx, account);
      });
    } catch (error) {
      throw this.mapErrors(error);
    }
  }

  /** Freezes the opening balance for good: the database refuses to unlock it or post round it. */
  async lockOpeningBalance(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    try {
      return await this.prisma.withContext(tenant, async (tx) => {
        const account = await this.load(tx, legalEntityId, id);
        if (account.openingBalanceLockedAt) {
          throw new ConflictException('The opening balance of this account is already locked');
        }
        const row = await tx.financialAccount.update({
          where: { id: account.id },
          data: { openingBalanceLockedAt: new Date(), openingBalanceLockedByUserId: tenant.userId },
          select: SELECT,
        });
        return this.presentOne(tx, row);
      });
    } catch (error) {
      throw this.mapErrors(error);
    }
  }

  private async presentOne(tx: Tx, row: Row) {
    const [balances, openings] = await Promise.all([
      ledgerBalances(tx, [row.ledgerAccountId]),
      openingJournals(tx, [row]),
    ]);
    return present(row, balances.get(row.ledgerAccountId), openings.get(row.id));
  }

  /** Posts an opening-balance journal against Opening Balance Equity; negative means overdrawn. */
  private async postOpening(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    account: Row,
    currency: string,
    input: { amount: Decimal; date: string; reason?: string },
  ) {
    const equity = await tx.ledgerAccount.findFirst({
      where: { legalEntityId, systemKey: 'opening_balance_equity' },
      select: { id: true },
    });
    if (!equity) {
      throw new BadRequestException('The chart of accounts has no Opening Balance Equity account');
    }
    const abs = input.amount.abs();
    const inFavour = input.amount.gt(0);
    await this.journals.postSystemJournal(tx, tenant, legalEntityId, {
      entryDate: parseIsoDate(input.date),
      description: input.reason
        ? `Opening balance: ${account.name} (${input.reason})`
        : `Opening balance: ${account.name}`,
      source: 'OPENING_BALANCE',
      sourceId: account.id,
      currency,
      lines: [
        { accountId: account.ledgerAccountId, ...(inFavour ? { debit: abs } : { credit: abs }) },
        { accountId: equity.id, ...(inFavour ? { credit: abs } : { debit: abs }) },
      ],
    });
  }

  private async load(tx: Tx, legalEntityId: string, id: string) {
    const row = await tx.financialAccount.findFirst({
      where: { id, legalEntityId },
      select: SELECT,
    });
    if (!row) throw new NotFoundException('Account not found');
    return row;
  }

  private mapErrors(error: unknown): unknown {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException(
        'This company already has an account with that name',
      );
    }
    return ruleErrorToHttp(error);
  }
}
