import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { JournalsService } from '../accounting/journals/journals.service.js';
import { parseIsoDate } from '../common/dates.js';
import { ruleErrorToHttp } from '../common/db-errors.js';
import { Decimal } from '../common/money.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';
import type {
  CreateFinancialAccountInput,
  ListFinancialAccountsQuery,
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

function present(row: Row, balance: Decimal | undefined) {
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
      const balances = await ledgerBalances(
        tx,
        rows.map((r) => r.ledgerAccountId),
      );
      return rows.map((r) => present(r, balances.get(r.ledgerAccountId)));
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      const row = await this.load(tx, legalEntityId, id);
      const balances = await ledgerBalances(tx, [row.ledgerAccountId]);
      return present(row, balances.get(row.ledgerAccountId));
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

        let balance = new Decimal(0);
        if (input.openingBalance) {
          const equity = await tx.ledgerAccount.findFirst({
            where: { legalEntityId, systemKey: 'opening_balance_equity' },
            select: { id: true },
          });
          if (!equity) {
            throw new BadRequestException(
              'The chart of accounts has no Opening Balance Equity account',
            );
          }
          balance = new Decimal(input.openingBalance.amount);
          const abs = balance.abs();
          const inFavour = balance.gt(0);
          await this.journals.postSystemJournal(tx, tenant, legalEntityId, {
            entryDate: parseIsoDate(input.openingBalance.date),
            description: `Opening balance: ${input.name}`,
            source: 'OPENING_BALANCE',
            sourceId: account.id,
            currency: entity.baseCurrency,
            lines: [
              { accountId: ledger.id, ...(inFavour ? { debit: abs } : { credit: abs }) },
              { accountId: equity.id, ...(inFavour ? { credit: abs } : { debit: abs }) },
            ],
          });
        }
        return present(account, balance);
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
        const balances = await ledgerBalances(tx, [row.ledgerAccountId]);
        return present(row, balances.get(row.ledgerAccountId));
      });
    } catch (error) {
      throw this.mapErrors(error);
    }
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
