// ── Shared API contracts (mirrors the NestJS response shapes) ────────────────

export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
export type NormalBalance = "DEBIT" | "CREDIT";
export type AccountStatus = "ACTIVE" | "ARCHIVED";
export type FinancialAccountKind = "BANK" | "MOBILE_MONEY" | "CASH";
export type TransactionType = "INCOME" | "EXPENSE" | "TRANSFER";
export type TransactionStatus = "DRAFT" | "POSTED" | "VOIDED";
export type JournalStatus = "DRAFT" | "POSTED";
export type JournalSource =
  | "MANUAL"
  | "REVERSAL"
  | "OPENING_BALANCE"
  | "TRANSACTION"
  | "SYSTEM"
  | "INVOICE"
  | "INVOICE_PAYMENT";
export type InvoiceStatus = "DRAFT" | "ISSUED" | "PAID" | "VOIDED";
export type InvoiceDirection = "SALES" | "PURCHASE";
export type PeriodStatus = "OPEN" | "CLOSED";

export interface AuthTokens {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
}

export interface RoleSummary {
  key: string;
  name: string;
}

export interface LegalEntitySummary {
  id: string;
  name: string;
  baseCurrency: string;
  isDefault: boolean;
}

export interface Organisation {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  baseCurrency: string;
  membershipId: string;
  roles: RoleSummary[];
  permissions: string[];
  legalEntities: LegalEntitySummary[];
}

export interface MeResponse {
  user: User;
  organisations: Organisation[];
}

export type LoginResponse = AuthTokens;

export interface RegisterResponse extends AuthTokens {
  userId: string;
  organisation: { id: string; name: string; slug: string };
  legalEntity: { id: string; name: string };
}

export interface LegalEntity {
  id: string;
  name: string;
  legalName: string | null;
  registrationNumber: string | null;
  taxId: string | null;
  countryCode: string;
  baseCurrency: string;
  fiscalYearStartMonth: number;
  isDefault: boolean;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  description: string | null;
  type: AccountType;
  normalBalance: NormalBalance;
  parentId: string | null;
  isPostable: boolean;
  currency: string | null;
  systemKey: string | null;
  isSystem: boolean;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialAccount {
  id: string;
  name: string;
  kind: FinancialAccountKind;
  institution: string | null;
  accountNumber: string | null;
  currency: string;
  status: AccountStatus;
  ledgerAccountId: string;
  ledgerAccountCode: string;
  balance: string;
  /** The live opening-balance journal, if any. */
  openingBalance: { amount: string; date: string; journalId: string; journalNumber: string | null } | null;
  /** Once locked, the opening balance can never change again. */
  openingBalanceLocked: boolean;
  openingBalanceLockedAt: string | null;
  openingBalanceLockedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountRef {
  id: string;
  name: string;
  kind: FinancialAccountKind;
}

export interface CategoryRef {
  id: string;
  code: string;
  name: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  status: TransactionStatus;
  transactionDate: string;
  description: string;
  reference: string | null;
  counterparty: string | null;
  amount: string;
  financialAccount: AccountRef;
  toFinancialAccount: AccountRef | null;
  categoryAccount: CategoryRef | null;
  project: { id: string; code: string; name: string } | null;
  journal: { id: string; number: string | null } | null;
  voidJournal: { id: string; number: string | null } | null;
  createdByUserId: string;
  postedByUserId: string | null;
  postedAt: string | null;
  voidedByUserId: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface JournalListItem {
  id: string;
  number: string | null;
  entryDate: string;
  description: string;
  reference: string | null;
  status: JournalStatus;
  source: JournalSource;
  total: string;
  isReversal: boolean;
  isReversed: boolean;
}

export interface JournalLine {
  id: string;
  lineNumber: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  description: string | null;
  debit: string;
  credit: string;
}

export interface Journal {
  id: string;
  number: string | null;
  entryDate: string;
  description: string;
  reference: string | null;
  status: JournalStatus;
  source: JournalSource;
  sourceId: string | null;
  currency: string;
  totalDebit: string;
  totalCredit: string;
  balanced: boolean;
  periodId: string | null;
  reversalOf: { id: string; number: string | null } | null;
  reversedBy: { id: string; number: string | null } | null;
  createdByUserId: string;
  postedByUserId: string | null;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: JournalLine[];
}

export interface AccountingPeriod {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  closedAt: string | null;
  closedByUserId: string | null;
  postedJournals: number;
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  status: AccountStatus;
  debit: string;
  credit: string;
}

export interface TrialBalance {
  legalEntityId: string;
  currency: string;
  asOf: string;
  accounts: TrialBalanceRow[];
  totals: { debit: string; credit: string; balanced: boolean };
}

export interface GeneralLedgerRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  openingBalance: string;
  debit: string;
  credit: string;
  closingBalance: string;
  lineCount: number;
}

export interface GeneralLedger {
  legalEntityId: string;
  currency: string;
  from: string;
  to: string;
  accounts: GeneralLedgerRow[];
  totals: { debit: string; credit: string };
}

export interface AccountLedgerLine {
  lineId: string;
  journalId: string;
  number: string | null;
  entryDate: string;
  description: string;
  journalDescription: string;
  reference: string | null;
  source: JournalSource;
  debit: string;
  credit: string;
  balance: string;
}

export interface AccountLedger {
  legalEntityId: string;
  currency: string;
  from: string;
  to: string;
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    normalBalance: NormalBalance;
    status: AccountStatus;
  };
  openingBalance: string;
  totals: { debit: string; credit: string };
  closingBalance: string;
  lines: AccountLedgerLine[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Contact {
  id: string;
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  address: string | null;
  paymentTermsDays: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceSummary {
  id: string;
  number: string | null;
  reference: string | null;
  status: InvoiceStatus;
  contact: { id: string; name: string };
  issueDate: string;
  dueDate: string;
  currency: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  overdueDays: number;
  createdAt: string;
}

export interface InvoiceLineDetail {
  id: string;
  lineNumber: number;
  description: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  projectId: string | null;
}

export interface InvoicePayment {
  id: string;
  paymentDate: string;
  amount: string;
  reference: string | null;
  status: "POSTED" | "VOIDED";
  financialAccount: { id: string; name: string };
  journal: { id: string; number: string | null } | null;
  voidedAt: string | null;
}

export interface InvoiceDetail extends InvoiceSummary {
  notes: string | null;
  journal: { id: string; number: string | null } | null;
  voidJournal: { id: string; number: string | null } | null;
  lines: InvoiceLineDetail[];
  payments: InvoicePayment[];
  createdByUserId: string;
  issuedByUserId: string | null;
  issuedAt: string | null;
  voidedByUserId: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  organisationId: string;
  legalEntityId: string | null;
  actorUserId: string | null;
  tableName: string;
  recordId: string | null;
  action: "INSERT" | "UPDATE" | "DELETE" | string;
  changes: unknown;
  occurredAt: string;
  /** Who made the change; null for database maintenance. */
  actor: { id: string; name: string; email: string | null } | null;
  /** A readable name for the record, e.g. "JE-000012 · Office rent". */
  recordLabel: string | null;
}

export interface AuditPage extends Paged<AuditLog> {
  /** Names for ids that appear inside `changes`. */
  refs: Record<string, string>;
}

export interface AuditActor {
  id: string;
  name: string;
  email: string | null;
}

// ── Request payloads ─────────────────────────────────────────────────────────

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  fullName: string;
  email: string;
  password: string;
  organisationName: string;
  companyName?: string;
}

export interface CreateFinancialAccountInput {
  name: string;
  kind: FinancialAccountKind;
  institution?: string | null;
  accountNumber?: string | null;
  openingBalance?: { amount: string; date: string };
}

export interface CreateTransactionInput {
  type: TransactionType;
  transactionDate: string;
  description: string;
  reference?: string | null;
  counterparty?: string | null;
  amount: string;
  financialAccountId: string;
  categoryAccountId?: string;
  toFinancialAccountId?: string;
  /** Income and expenses only. */
  projectId?: string;
  post?: boolean;
}

export interface CreateJournalLineInput {
  accountId: string;
  description?: string | null;
  debit?: string;
  credit?: string;
}

export interface CreateJournalInput {
  entryDate: string;
  description: string;
  reference?: string | null;
  lines: CreateJournalLineInput[];
  post?: boolean;
}

export interface CreateAccountInput {
  code: string;
  name: string;
  description?: string | null;
  type?: AccountType;
  parentId?: string | null;
  isHeader?: boolean;
  normalBalance?: NormalBalance;
  currency?: string | null;
}

export interface CreateLegalEntityInput {
  name: string;
  legalName?: string | null;
  registrationNumber?: string | null;
  taxId?: string | null;
  countryCode?: string;
  baseCurrency?: string;
  fiscalYearStartMonth?: number;
}

export interface CreateContactInput {
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
  email?: string | null;
  phone?: string | null;
  taxId?: string | null;
  address?: string | null;
  paymentTermsDays?: number;
}

export interface CreateInvoiceInput {
  contactId: string;
  issueDate: string;
  dueDate?: string;
  reference?: string | null;
  notes?: string | null;
  lines: Array<{
    description: string;
    accountId: string;
    quantity: string;
    unitPrice: string;
    projectId?: string | null;
  }>;
  issue?: boolean;
}

export interface UpdateInvoiceInput {
  contactId?: string;
  issueDate?: string;
  dueDate?: string;
  reference?: string | null;
  notes?: string | null;
  lines?: CreateInvoiceInput["lines"];
}

export interface RecordPaymentInput {
  financialAccountId: string;
  paymentDate: string;
  amount: string;
  reference?: string | null;
}

// ── Projects ─────────────────────────────────────────────────────────────────

export type ProjectStatus = "ACTIVE" | "COMPLETED";

/** Revenue, cost and budget figures come from posted journal lines tagged to the project. */
export interface ProjectFigures {
  revenue: string;
  cost: string;
  profit: string;
  marginPercent: string | null;
  contractValue: string | null;
  revenueRemaining: string | null;
  budgetCost: string | null;
  budgetRemaining: string | null;
  budgetUsedPercent: string | null;
}

export interface Project extends ProjectFigures {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  contact: { id: string; name: string } | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectPnlLine {
  accountId: string;
  code: string;
  name: string;
  amount: string;
}

export interface ProjectProfitAndLoss extends ProjectFigures {
  project: { id: string; code: string; name: string; status: ProjectStatus };
  from: string | null;
  to: string | null;
  revenueByAccount: ProjectPnlLine[];
  costsByAccount: ProjectPnlLine[];
}

export interface CreateProjectInput {
  code: string;
  name: string;
  description?: string | null;
  contactId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  contractValue?: string | null;
  budgetCost?: string | null;
}

// ── Team & roles ─────────────────────────────────────────────────────────────

export interface RoleRef {
  id: string;
  key: string;
  name: string;
}

export interface TeamMember {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  role: RoleRef | null;
  allEntities: boolean;
  legalEntities: { id: string; name: string }[];
  joinedAt: string;
  invitedBy: string | null;
  lastActiveAt: string | null;
  isYou: boolean;
}

export interface TeamRole extends RoleRef {
  description: string | null;
  isSystem: boolean;
  memberCount: number;
  permissions: string[];
  /** You hold every permission of this role, so you may give it to others. */
  assignable: boolean;
  /** A custom role you may change or delete (never one you hold yourself). */
  editable: boolean;
}

export interface TeamRolesResponse {
  roles: TeamRole[];
  groups: { label: string; permissions: { key: string; description: string }[] }[];
  /** Permissions each permission needs to be usable; saved roles always include them. */
  requires: Record<string, string[]>;
}

export interface RoleInput {
  name: string;
  description?: string;
  permissions: string[];
}

export interface TeamInvitation {
  id: string;
  email: string;
  fullName: string | null;
  role: RoleRef;
  allEntities: boolean;
  legalEntities: { id: string; name: string }[];
  invitedBy: string | null;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
}

export interface InviteInput {
  email: string;
  fullName?: string;
  roleId: string;
  allEntities: boolean;
  legalEntityIds: string[];
}

export interface InviteResult {
  invitation: { id: string; email: string; expiresAt: string; role: { id: string; name: string } };
  /** Shown once: only a hash is stored. */
  token: string;
}

export interface UpdateMemberInput {
  roleId?: string;
  allEntities?: boolean;
  legalEntityIds?: string[];
  status?: "ACTIVE" | "SUSPENDED";
}

export interface InvitationPreview {
  organisationName: string;
  email: string;
  fullName: string | null;
  roleName: string;
  invitedBy: string | null;
  expiresAt: string;
  state: "open" | "revoked" | "accepted" | "expired";
  accountExists: boolean;
}

export interface AcceptInvitationResponse extends AuthTokens {
  organisationId: string;
}

// ── Transaction import ───────────────────────────────────────────────────────

export interface ImportRowInput {
  line: number;
  direction: "IN" | "OUT";
  transactionDate: string;
  description: string;
  reference?: string | null;
  counterparty?: string | null;
  amount: string;
  categoryAccountId?: string;
  otherFinancialAccountId?: string;
  projectId?: string;
  /** The row's own account, when the file holds several. */
  financialAccountId?: string;
}

export interface ImportRowReport {
  line: number;
  errors: string[];
  warnings: string[];
  duplicateOf: { id: string; description: string; status: string } | null;
  closedPeriod: boolean;
  /** An earlier line of the file is the other side of the same transfer. */
  transferPairOf: number | null;
}

export interface ImportResult {
  dryRun: boolean;
  summary: {
    rows: number;
    withErrors: number;
    duplicates: number;
    inClosedPeriods: number;
    moneyIn: string;
    moneyOut: string;
  };
  rows: ImportRowReport[];
  created: number;
  ids: string[];
}

export interface DeleteManyResult {
  deleted: number;
  notDrafts: number;
}

export interface PostManyResult {
  posted: number;
  skipped: { id: string; reason: string }[];
  notDrafts: number;
}
