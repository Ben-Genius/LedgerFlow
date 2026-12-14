import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';

const isoDate = z.iso.date('Use a date like 2026-12-31');

/** Line-level tables: every journal or invoice writes several, so they can be hidden. */
const LINE_TABLES = ['journal_lines', 'invoice_lines'];

export const listAuditQuerySchema = z.object({
  legalEntityId: z.uuid().optional(),
  tableName: z.string().max(63).optional(),
  recordId: z.uuid().optional(),
  actorUserId: z.uuid().optional(),
  action: z.enum(['INSERT', 'UPDATE', 'DELETE']).optional(),
  /** Inclusive calendar days, in UTC. */
  from: isoDate.optional(),
  to: isoDate.optional(),
  hideLines: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListAuditQuery = z.output<typeof listAuditQuerySchema>;

/**
 * How each audited table names one of its rows, as SQL over alias `t`. Only these tables are
 * ever looked up, so the names below are the only ones interpolated into SQL.
 */
const LABEL_SQL: Record<string, string> = {
  organisations: `t.name`,
  legal_entities: `t.name`,
  memberships: `(SELECT u.full_name FROM users u WHERE u.id = t.user_id)`,
  entity_access: `(SELECT u.full_name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = t.membership_id)
                  || ' → ' || (SELECT e.name FROM legal_entities e WHERE e.id = t.legal_entity_id)`,
  roles: `t.name`,
  invitations: `t.email`,
  chart_of_accounts: `t.code || ' · ' || t.name`,
  accounting_periods: `to_char(t.start_date, 'FMMonth YYYY')`,
  journal_entries: `COALESCE(t.number, 'Draft journal') || ' · ' || t.description`,
  journal_lines: `'Line ' || t.line_number || ' of ' || COALESCE((SELECT j.number FROM journal_entries j WHERE j.id = t.journal_entry_id), 'a draft journal')`,
  financial_accounts: `t.name`,
  transactions: `t.description`,
  contacts: `t.name`,
  invoices: `COALESCE(t.number, CASE t.direction WHEN 'SALES' THEN 'Draft invoice' ELSE 'Draft bill' END)
             || ' · ' || (SELECT c.name FROM contacts c WHERE c.id = t.contact_id)`,
  invoice_lines: `'Line ' || t.line_number || ' of ' || COALESCE((SELECT i.number FROM invoices i WHERE i.id = t.invoice_id), 'a draft') || ': ' || t.description`,
  invoice_payments: `'Payment of ' || t.amount::text || ' on ' || COALESCE((SELECT i.number FROM invoices i WHERE i.id = t.invoice_id), 'a draft')`,
  projects: `t.code || ' · ' || t.name`,
};

/** Which table a foreign-key column points at, so ids inside a change can be named. */
function refTable(column: string): string | null {
  if (column === 'organisation_id') return 'organisations';
  if (column === 'legal_entity_id') return 'legal_entities';
  if (column === 'user_id' || column.endsWith('_user_id')) return 'users';
  if (['account_id', 'category_account_id', 'ledger_account_id', 'parent_id'].includes(column)) return 'chart_of_accounts';
  if (column.endsWith('financial_account_id')) return 'financial_accounts';
  if (column.endsWith('journal_entry_id') || column === 'reversal_of_id') return 'journal_entries';
  if (column === 'contact_id') return 'contacts';
  if (column === 'project_id') return 'projects';
  if (column === 'invoice_id') return 'invoices';
  if (column === 'period_id') return 'accounting_periods';
  if (column === 'role_id') return 'roles';
  if (column === 'membership_id') return 'memberships';
  return null;
}

/** source_id on a journal points at whatever produced it. */
const SOURCE_TABLES = ['transactions', 'invoices', 'invoice_payments', 'financial_accounts'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads the audit history that database triggers write for every change to organisation
 * data. RLS limits it to the current organisation and the companies the caller can access.
 * Each entry comes back with the person who made it, a readable name for the record, and
 * names for the ids inside the change, so auditors never have to decode a UUID.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenant: TenantRequestContext, query: ListAuditQuery) {
    return this.prisma.withContext(tenant, async (tx) => {
      const where: Prisma.AuditLogWhereInput = {
        // A company's trail also shows organisation-wide changes (team, roles), which have no company.
        ...(query.legalEntityId ? { OR: [{ legalEntityId: query.legalEntityId }, { legalEntityId: null }] } : {}),
        recordId: query.recordId,
        actorUserId: query.actorUserId,
        action: query.action,
        tableName: query.tableName ?? (query.hideLines ? { notIn: LINE_TABLES } : undefined),
        occurredAt:
          query.from || query.to
            ? {
                gte: query.from ? new Date(`${query.from}T00:00:00Z`) : undefined,
                lt: query.to ? new Date(new Date(`${query.to}T00:00:00Z`).getTime() + 86_400_000) : undefined,
              }
            : undefined,
      };
      const [total, items] = await Promise.all([
        tx.auditLog.count({ where }),
        tx.auditLog.findMany({
          where,
          orderBy: { occurredAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      const { actors, records, refs } = await this.describe(tx, items);
      return {
        page: query.page,
        pageSize: query.pageSize,
        total,
        items: items.map((item) => ({
          ...item,
          actor: item.actorUserId ? (actors.get(item.actorUserId) ?? { id: item.actorUserId, name: 'Former member', email: null }) : null,
          recordLabel: (item.recordId && records.get(`${item.tableName}:${item.recordId}`)) ?? snapshotLabel(item.tableName, item.changes),
        })),
        /** Names for ids that appear inside `changes`, keyed by id. */
        refs: Object.fromEntries(refs),
      };
    });
  }

  /** People who appear in this organisation's audit history, for the "who" filter. */
  actors(tenant: TenantRequestContext) {
    return this.prisma.withContext(tenant, async (tx) => {
      const rows = await tx.auditLog.findMany({
        where: { actorUserId: { not: null } },
        distinct: ['actorUserId'],
        select: { actorUserId: true },
      });
      const users = await tx.user.findMany({
        where: { id: { in: rows.map((r) => r.actorUserId!) } },
        select: { id: true, fullName: true, email: true },
        orderBy: { fullName: 'asc' },
      });
      return users.map((u) => ({ id: u.id, name: u.fullName, email: u.email }));
    });
  }

  private async describe(
    tx: Tx,
    items: { tableName: string; recordId: string | null; actorUserId: string | null; changes: Prisma.JsonValue }[],
  ) {
    // Ids to name, grouped by the table they live in.
    const wanted = new Map<string, Set<string>>();
    const want = (table: string, id: unknown) => {
      if (typeof id !== 'string' || !UUID.test(id)) return;
      if (!wanted.has(table)) wanted.set(table, new Set());
      wanted.get(table)!.add(id);
    };
    for (const item of items) {
      if (item.recordId) want(item.tableName, item.recordId);
      if (item.actorUserId) want('users', item.actorUserId);
      for (const [column, raw] of Object.entries(asObject(item.changes))) {
        // UPDATE stores [old, new]; INSERT and DELETE store the value itself.
        const values = Array.isArray(raw) && raw.length === 2 ? raw : [raw];
        for (const value of values) {
          if (column === 'source_id') SOURCE_TABLES.forEach((t) => want(t, value));
          const table = refTable(column);
          if (table) want(table, value);
        }
      }
    }

    const labels = new Map<string, string>();
    const actors = new Map<string, { id: string; name: string; email: string | null }>();
    await Promise.all(
      [...wanted].map(async ([table, ids]) => {
        if (table === 'users') {
          const users = await tx.user.findMany({
            where: { id: { in: [...ids] } },
            select: { id: true, fullName: true, email: true },
          });
          for (const u of users) {
            actors.set(u.id, { id: u.id, name: u.fullName, email: u.email });
            labels.set(`users:${u.id}`, u.fullName);
          }
          return;
        }
        const sql = LABEL_SQL[table];
        if (!sql) return;
        // `table` and `sql` come from LABEL_SQL only; the ids are bound as a parameter.
        const rows = await tx.$queryRawUnsafe<{ id: string; label: string | null }[]>(
          `SELECT t.id::text AS id, ${sql} AS label FROM "${table}" t WHERE t.id = ANY($1::uuid[])`,
          [...ids],
        );
        for (const r of rows) if (r.label) labels.set(`${table}:${r.id}`, r.label);
      }),
    );

    const refs = new Map<string, string>();
    for (const [key, label] of labels) refs.set(key.slice(key.indexOf(':') + 1), label);
    return { actors, records: labels, refs };
  }
}

function asObject(value: Prisma.JsonValue): Record<string, Prisma.JsonValue> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Prisma.JsonValue>) : {};
}

/** For a record that no longer exists: name it from the row the log itself holds. */
function snapshotLabel(table: string, changes: Prisma.JsonValue): string | null {
  const row = asObject(changes);
  const text = (key: string) => (typeof row[key] === 'string' ? (row[key] as string) : null);
  if (table === 'journal_lines' || table === 'invoice_lines') {
    return row.line_number != null ? `Line ${String(row.line_number)}` : null;
  }
  const code = text('code');
  const name = text('name');
  if (code && name) return `${code} · ${name}`;
  return text('number') ?? name ?? text('description') ?? text('email');
}
