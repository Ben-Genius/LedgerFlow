/**
 * Turns raw audit rows (table names, column names, UUIDs, enum values) into the words an
 * auditor reads: who did what to which record, and each field's value before and after.
 */
import type { AuditLog } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

/** What a row of each table is called, singular. */
export const RECORD_TYPES: Record<string, string> = {
  journal_entries: "journal",
  journal_lines: "journal line",
  transactions: "transaction",
  financial_accounts: "bank, MoMo or cash account",
  chart_of_accounts: "ledger account",
  accounting_periods: "accounting period",
  invoices: "invoice or bill",
  invoice_lines: "invoice line",
  invoice_payments: "payment",
  contacts: "customer or supplier",
  projects: "project",
  legal_entities: "company",
  organisations: "organisation",
  memberships: "team member",
  membership_roles: "member's role",
  entity_access: "company access",
  roles: "role",
  invitations: "invitation",
};

/** Filter options, in the order an auditor usually works. */
export const RECORD_TYPE_OPTIONS = [
  { value: "", label: "All records" },
  { value: "journal_entries", label: "Journals" },
  { value: "journal_lines", label: "Journal lines" },
  { value: "transactions", label: "Transactions" },
  { value: "financial_accounts", label: "Bank, MoMo & cash accounts" },
  { value: "chart_of_accounts", label: "Chart of accounts" },
  { value: "accounting_periods", label: "Accounting periods" },
  { value: "invoices", label: "Invoices & bills" },
  { value: "invoice_lines", label: "Invoice lines" },
  { value: "invoice_payments", label: "Payments" },
  { value: "contacts", label: "Customers & suppliers" },
  { value: "projects", label: "Projects" },
  { value: "memberships", label: "Team members" },
  { value: "roles", label: "Roles" },
  { value: "invitations", label: "Invitations" },
  { value: "legal_entities", label: "Companies" },
];

export const ACTION_OPTIONS = [
  { value: "", label: "Any action" },
  { value: "INSERT", label: "Created" },
  { value: "UPDATE", label: "Changed" },
  { value: "DELETE", label: "Deleted" },
];

/** Columns that never help an auditor: internal keys and bookkeeping timestamps. */
const HIDDEN = new Set(["id", "organisation_id", "updated_at", "token_hash", "password_hash"]);

const FIELD_LABELS: Record<string, string> = {
  legal_entity_id: "Company",
  transaction_date: "Date",
  entry_date: "Date",
  payment_date: "Payment date",
  issue_date: "Issue date",
  due_date: "Due date",
  start_date: "Start",
  end_date: "End",
  account_id: "Ledger account",
  category_account_id: "Category",
  ledger_account_id: "Ledger account",
  financial_account_id: "Account",
  to_financial_account_id: "Transfer to",
  journal_entry_id: "Journal",
  void_journal_entry_id: "Reversing journal",
  reversal_of_id: "Reverses",
  parent_id: "Parent account",
  contact_id: "Customer or supplier",
  project_id: "Project",
  invoice_id: "Invoice or bill",
  period_id: "Period",
  role_id: "Role",
  membership_id: "Member",
  user_id: "Person",
  source_id: "Created from",
  line_number: "Line",
  total_debit: "Total debit",
  total_credit: "Total credit",
  unit_price: "Unit price",
  is_postable: "Can be posted to",
  normal_balance: "Normal balance",
  system_key: "System key",
  void_reason: "Void reason",
  opening_balance_locked_at: "Opening balance locked",
  opening_balance_locked_by_user_id: "Opening balance locked by",
  all_entities: "All companies",
  legal_entity_ids: "Companies",
  payment_terms_days: "Payment terms (days)",
  base_currency: "Base currency",
  fiscal_year_start_month: "Financial year starts (month)",
};

const MONEY = new Set(["amount", "debit", "credit", "total", "total_debit", "total_credit", "unit_price", "contract_value", "budget_cost", "balance"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fieldLabel(column: string): string {
  if (FIELD_LABELS[column]) return FIELD_LABELS[column];
  const base = column.replace(/_user_id$/, "_by").replace(/_id$/, "").replace(/_at$/, "");
  const words = base.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One value as text: names for ids, money, dates, Yes/No, and "Draft" for DRAFT. */
export function formatValue(column: string, value: unknown, refs: Record<string, string>, currency: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map((v) => formatValue(column, v, refs, currency)).join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  if (UUID.test(text)) return refs[text] ?? "a record that no longer exists";
  if (MONEY.has(column) && /^-?\d+(\.\d+)?$/.test(text)) return formatMoney(text, currency);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return formatDateTime(text);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text);
  if (/^[A-Z][A-Z_]+$/.test(text)) {
    const words = text.toLowerCase().replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return text;
}

export interface FieldChange {
  column: string;
  label: string;
  before: string | null;
  after: string | null;
}

/**
 * The fields worth reading. Creations list every filled-in field, deletions every field the
 * record had, and changes each field's value before and after.
 */
export function fieldChanges(row: AuditLog, refs: Record<string, string>, currency: string): FieldChange[] {
  const changes = row.changes && typeof row.changes === "object" && !Array.isArray(row.changes) ? (row.changes as Record<string, unknown>) : {};
  const result: FieldChange[] = [];
  for (const [column, raw] of Object.entries(changes)) {
    if (HIDDEN.has(column)) continue;
    if (row.action === "UPDATE" && Array.isArray(raw) && raw.length === 2) {
      result.push({ column, label: fieldLabel(column), before: formatValue(column, raw[0], refs, currency), after: formatValue(column, raw[1], refs, currency) });
    } else if (row.action === "DELETE") {
      if (raw === null || column === "created_at") continue;
      result.push({ column, label: fieldLabel(column), before: formatValue(column, raw, refs, currency), after: null });
    } else {
      if (raw === null || raw === false || column === "created_at") continue;
      result.push({ column, label: fieldLabel(column), before: null, after: formatValue(column, raw, refs, currency) });
    }
  }
  return result;
}

/** The verb for what happened, read from the change where a status or lock moved. */
export function actionVerb(row: AuditLog): string {
  const changes = (row.changes ?? {}) as Record<string, unknown>;
  if (row.action === "INSERT") {
    if (row.tableName === "journal_entries" && changes.source === "REVERSAL") return "Created reversal";
    return "Created";
  }
  if (row.action === "DELETE") return "Deleted";
  const status = changes.status;
  if (Array.isArray(status) && status.length === 2) {
    const to = String(status[1]);
    const verbs: Record<string, string> = {
      POSTED: "Posted",
      VOIDED: "Voided",
      ISSUED: "Issued",
      APPROVED: "Approved",
      PAID: "Marked paid",
      CLOSED: "Closed",
      OPEN: "Reopened",
      ARCHIVED: "Archived",
      ACTIVE: "Restored",
      COMPLETED: "Completed",
      SUSPENDED: "Suspended",
    };
    if (verbs[to]) return verbs[to];
  }
  const locked = changes.opening_balance_locked_at;
  if (Array.isArray(locked) && locked[0] === null && locked[1]) return "Locked opening balance of";
  return "Changed";
}

export const ACTION_TONE: Record<string, "success" | "info" | "danger" | "warning" | "neutral"> = {
  Created: "success",
  "Created reversal": "warning",
  Deleted: "danger",
  Voided: "danger",
  Posted: "info",
  Issued: "info",
  Closed: "neutral",
  "Locked opening balance of": "neutral",
};

/** "Posted journal" + the record's own name, as one line. */
export function headline(row: AuditLog): { verb: string; type: string; record: string } {
  return {
    verb: actionVerb(row),
    type: RECORD_TYPES[row.tableName] ?? row.tableName.replace(/_/g, " "),
    record: row.recordLabel ?? "",
  };
}

export function actorName(row: AuditLog): string {
  return row.actor?.name ?? "System";
}

/** The change as one line of text, for summaries and the CSV export. */
export function changeText(row: AuditLog, refs: Record<string, string>, currency: string, limit = Infinity): string {
  const fields = fieldChanges(row, refs, currency);
  const parts = fields.slice(0, limit).map((f) =>
    row.action === "UPDATE" ? `${f.label}: ${f.before} → ${f.after}` : `${f.label}: ${f.after ?? f.before}`,
  );
  if (fields.length > limit) parts.push(`+${fields.length - limit} more`);
  return parts.join("; ");
}
