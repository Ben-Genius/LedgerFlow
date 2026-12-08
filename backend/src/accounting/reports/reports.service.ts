import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { formatIsoDate, monthBounds, parseIsoDate } from '../../common/dates.js';
import { Decimal } from '../../common/money.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { TenantRequestContext } from '../../tenancy/tenant.decorators.js';
import { assertEntityAccess, requireEntity } from '../entity-scope.js';
import type {
  AccountLedgerQuery,
  GeneralLedgerQuery,
  TrialBalanceQuery,
} from './reports.schemas.js';

type NormalBalance = 'DEBIT' | 'CREDIT';

/**
 * Debit-minus-credit turned into the account's own direction: positive means the account
 * holds its usual kind of balance (a debit for assets and expenses, a credit otherwise).
 */
function inNormalDirection(debitMinusCredit: Decimal, normal: NormalBalance) {
  return normal === 'DEBIT' ? debitMinusCredit : debitMinusCredit.neg();
}

const money = (d: Decimal) => d.toFixed(2);

function today(): string {
  return formatIsoDate(new Date());
}

function resolveRange(q: { from?: string; to?: string }) {
  const to = q.to ?? (q.from && q.from > today() ? q.from : today());
  const from = q.from ?? formatIsoDate(monthBounds(parseIsoDate(to)).start);
  if (from > to) {
    throw new BadRequestException('"from" must be on or before "to"');
  }
  return { from, to };
}

/**
 * Financial reports read from posted journal lines only: drafts never count. Every query runs
 * inside the tenant context, so RLS limits it to companies the caller may open. Sums are done
 * in PostgreSQL NUMERIC and returned as text, so no amount passes through a JavaScript float.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Every postable account's balance as at a day, in a debit or a credit column. The two
   * column totals are equal whenever the books balance.
   */
  trialBalance(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: TrialBalanceQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    const asOf = query.asOf ?? today();
    return this.prisma.withContext(tenant, async (tx) => {
      const entity = await requireEntity(tx, legalEntityId);
      const rows = await tx.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          type: string;
          normal_balance: NormalBalance;
          status: string;
          debit: string;
          credit: string;
        }[]
      >`
        SELECT a.id, a.code, a.name, a.type::text AS type,
               a.normal_balance::text AS normal_balance, a.status::text AS status,
               COALESCE(SUM(p.debit), 0)::text AS debit,
               COALESCE(SUM(p.credit), 0)::text AS credit
        FROM chart_of_accounts a
        LEFT JOIN (
          SELECT l.account_id, l.debit, l.credit
          FROM journal_lines l
          JOIN journal_entries e ON e.id = l.journal_entry_id
          WHERE l.legal_entity_id = ${legalEntityId}::uuid
            AND e.status = 'POSTED'
            AND e.entry_date <= ${asOf}::date
        ) p ON p.account_id = a.id
        WHERE a.legal_entity_id = ${legalEntityId}::uuid
          AND a.is_postable
        GROUP BY a.id
        ORDER BY a.code`;

      let totalDebit = new Decimal(0);
      let totalCredit = new Decimal(0);
      const accounts = [];
      for (const r of rows) {
        const net = new Decimal(r.debit).minus(r.credit);
        if (net.isZero() && !query.includeZero) continue;
        const debit = net.gt(0) ? net : new Decimal(0);
        const credit = net.lt(0) ? net.neg() : new Decimal(0);
        totalDebit = totalDebit.plus(debit);
        totalCredit = totalCredit.plus(credit);
        accounts.push({
          accountId: r.id,
          code: r.code,
          name: r.name,
          type: r.type,
          normalBalance: r.normal_balance,
          status: r.status,
          debit: money(debit),
          credit: money(credit),
        });
      }

      return {
        legalEntityId,
        currency: entity.baseCurrency,
        asOf,
        accounts,
        totals: {
          debit: money(totalDebit),
          credit: money(totalCredit),
          balanced: totalDebit.eq(totalCredit),
        },
      };
    });
  }

  /**
   * One row per account with postings: opening balance, debits and credits in the range, and
   * closing balance. Balances are in the account's normal direction (see inNormalDirection).
   */
  generalLedger(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: GeneralLedgerQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    const { from, to } = resolveRange(query);
    return this.prisma.withContext(tenant, async (tx) => {
      const entity = await requireEntity(tx, legalEntityId);
      const rows = await tx.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          type: string;
          normal_balance: NormalBalance;
          opening: string;
          debit: string;
          credit: string;
          line_count: number;
        }[]
      >`
        SELECT a.id, a.code, a.name, a.type::text AS type,
               a.normal_balance::text AS normal_balance,
               COALESCE(SUM(l.debit - l.credit) FILTER (WHERE e.entry_date < ${from}::date), 0)::text AS opening,
               COALESCE(SUM(l.debit) FILTER (WHERE e.entry_date >= ${from}::date), 0)::text AS debit,
               COALESCE(SUM(l.credit) FILTER (WHERE e.entry_date >= ${from}::date), 0)::text AS credit,
               (COUNT(*) FILTER (WHERE e.entry_date >= ${from}::date))::int AS line_count
        FROM journal_lines l
        JOIN journal_entries e ON e.id = l.journal_entry_id
        JOIN chart_of_accounts a ON a.id = l.account_id
        WHERE l.legal_entity_id = ${legalEntityId}::uuid
          AND e.status = 'POSTED'
          AND e.entry_date <= ${to}::date
        GROUP BY a.id
        ORDER BY a.code`;

      let totalDebit = new Decimal(0);
      let totalCredit = new Decimal(0);
      const accounts = [];
      for (const r of rows) {
        const opening = new Decimal(r.opening);
        if (opening.isZero() && r.line_count === 0) continue;
        const debit = new Decimal(r.debit);
        const credit = new Decimal(r.credit);
        totalDebit = totalDebit.plus(debit);
        totalCredit = totalCredit.plus(credit);
        const closing = opening.plus(debit).minus(credit);
        accounts.push({
          accountId: r.id,
          code: r.code,
          name: r.name,
          type: r.type,
          normalBalance: r.normal_balance,
          openingBalance: money(inNormalDirection(opening, r.normal_balance)),
          debit: money(debit),
          credit: money(credit),
          closingBalance: money(inNormalDirection(closing, r.normal_balance)),
          lineCount: r.line_count,
        });
      }

      return {
        legalEntityId,
        currency: entity.baseCurrency,
        from,
        to,
        accounts,
        totals: { debit: money(totalDebit), credit: money(totalCredit) },
      };
    });
  }

  /**
   * The postings to one account in a date range, oldest first, each with the running balance
   * after it. The running balance carries across pages.
   */
  accountLedger(
    tenant: TenantRequestContext,
    legalEntityId: string,
    accountId: string,
    query: AccountLedgerQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    const { from, to } = resolveRange(query);
    const { page, pageSize } = query;
    return this.prisma.withContext(tenant, async (tx) => {
      const entity = await requireEntity(tx, legalEntityId);
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, legalEntityId },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          normalBalance: true,
          isPostable: true,
          status: true,
        },
      });
      if (!account) throw new NotFoundException('Account not found');
      if (!account.isPostable) {
        throw new BadRequestException(
          'This is a header account and has no postings of its own: open one of the accounts under it',
        );
      }
      const normal = account.normalBalance;

      const [summary] = await tx.$queryRaw<
        { opening: string; debit: string; credit: string; line_count: number }[]
      >`
        SELECT COALESCE(SUM(l.debit - l.credit) FILTER (WHERE e.entry_date < ${from}::date), 0)::text AS opening,
               COALESCE(SUM(l.debit) FILTER (WHERE e.entry_date >= ${from}::date), 0)::text AS debit,
               COALESCE(SUM(l.credit) FILTER (WHERE e.entry_date >= ${from}::date), 0)::text AS credit,
               (COUNT(*) FILTER (WHERE e.entry_date >= ${from}::date))::int AS line_count
        FROM journal_lines l
        JOIN journal_entries e ON e.id = l.journal_entry_id
        WHERE l.legal_entity_id = ${legalEntityId}::uuid
          AND l.account_id = ${accountId}::uuid
          AND e.status = 'POSTED'
          AND e.entry_date <= ${to}::date`;

      // Order: by date, then in the order journals were posted. The running sum is taken over
      // the whole range before paging, so page 2 continues from page 1.
      const lines = await tx.$queryRaw<
        {
          line_id: string;
          journal_id: string;
          number: string;
          entry_date: Date;
          journal_description: string;
          reference: string | null;
          source: string;
          line_description: string | null;
          debit: string;
          credit: string;
          running: string;
        }[]
      >`
        WITH ordered AS (
          SELECT l.id AS line_id, e.id AS journal_id, e.number, e.entry_date,
                 e.description AS journal_description, e.reference, e.source::text AS source,
                 l.description AS line_description, l.debit, l.credit,
                 SUM(l.debit - l.credit) OVER (
                   ORDER BY e.entry_date, e.posted_at, e.id, l.line_number
                   ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                 ) AS running,
                 ROW_NUMBER() OVER (
                   ORDER BY e.entry_date, e.posted_at, e.id, l.line_number
                 ) AS position
          FROM journal_lines l
          JOIN journal_entries e ON e.id = l.journal_entry_id
          WHERE l.legal_entity_id = ${legalEntityId}::uuid
            AND l.account_id = ${accountId}::uuid
            AND e.status = 'POSTED'
            AND e.entry_date BETWEEN ${from}::date AND ${to}::date
        )
        SELECT line_id, journal_id, number, entry_date, journal_description, reference, source,
               line_description, debit::text AS debit, credit::text AS credit,
               running::text AS running
        FROM ordered
        WHERE position > ${(page - 1) * pageSize}
        ORDER BY position
        LIMIT ${pageSize}`;

      const opening = new Decimal(summary.opening);
      const debit = new Decimal(summary.debit);
      const credit = new Decimal(summary.credit);
      const closing = opening.plus(debit).minus(credit);

      return {
        legalEntityId,
        currency: entity.baseCurrency,
        from,
        to,
        account: {
          id: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          normalBalance: normal,
          status: account.status,
        },
        openingBalance: money(inNormalDirection(opening, normal)),
        totals: { debit: money(debit), credit: money(credit) },
        closingBalance: money(inNormalDirection(closing, normal)),
        lines: lines.map((l) => ({
          lineId: l.line_id,
          journalId: l.journal_id,
          number: l.number,
          entryDate: formatIsoDate(l.entry_date),
          description: l.line_description ?? l.journal_description,
          journalDescription: l.journal_description,
          reference: l.reference,
          source: l.source,
          debit: money(new Decimal(l.debit)),
          credit: money(new Decimal(l.credit)),
          balance: money(
            inNormalDirection(opening.plus(l.running), normal),
          ),
        })),
        page,
        pageSize,
        total: summary.line_count,
      };
    });
  }
}
