import { api, query } from "./client";
import type {
  AccountLedger,
  AccountingPeriod,
  AuditLog,
  Contact,
  CreateAccountInput,
  CreateContactInput,
  CreateFinancialAccountInput,
  CreateInvoiceInput,
  CreateJournalInput,
  CreateLegalEntityInput,
  CreateTransactionInput,
  DeleteManyResult,
  FinancialAccount,
  GeneralLedger,
  InvoiceDetail,
  InvoiceSummary,
  Journal,
  JournalListItem,
  LegalEntity,
  LoginInput,
  LoginResponse,
  MeResponse,
  Paged,
  Project,
  CreateProjectInput,
  RecordPaymentInput,
  RegisterInput,
  RegisterResponse,
  Transaction,
  TrialBalance,
  AcceptInvitationResponse,
  InvitationPreview,
  InviteInput,
  ImportResult,
  ImportRowInput,
  PostManyResult,
  RoleInput,
  InviteResult,
  TeamInvitation,
  TeamMember,
  TeamRolesResponse,
  UpdateMemberInput,
} from "./types";

// ── Auth ─────────────────────────────────────────────────────────────────────

export const authApi = {
  login: (input: LoginInput) =>
    api<LoginResponse>("/auth/login", { method: "POST", json: input }),
  register: (input: RegisterInput) =>
    api<RegisterResponse>("/auth/register", { method: "POST", json: input }),
  logout: () => api<void>("/auth/logout", { method: "POST" }),
  me: () => api<MeResponse>("/auth/me"),
  previewInvitation: (token: string) =>
    api<InvitationPreview>("/auth/invitations/preview", { method: "POST", json: { token } }),
  acceptInvitation: (input: { token: string; password: string; fullName?: string }) =>
    api<AcceptInvitationResponse>("/auth/invitations/accept", { method: "POST", json: input }),
};

// ── Team & roles ─────────────────────────────────────────────────────────────

export const teamApi = {
  invite: (org: string, input: InviteInput) =>
    api<InviteResult>("/team/invitations", { method: "POST", json: input, organisationId: org }),
  renew: (org: string, id: string) =>
    api<InviteResult>(`/team/invitations/${id}/renew`, { method: "POST", organisationId: org }),
  revoke: (org: string, id: string) =>
    api<void>(`/team/invitations/${id}`, { method: "DELETE", organisationId: org }),
  updateMember: (org: string, id: string, input: UpdateMemberInput) =>
    api<void>(`/team/members/${id}`, { method: "PATCH", json: input, organisationId: org }),
  createRole: (org: string, input: RoleInput) =>
    api<{ id: string }>("/team/roles", { method: "POST", json: input, organisationId: org }),
  updateRole: (org: string, id: string, input: RoleInput) =>
    api<void>(`/team/roles/${id}`, { method: "PATCH", json: input, organisationId: org }),
  deleteRole: (org: string, id: string) =>
    api<void>(`/team/roles/${id}`, { method: "DELETE", organisationId: org }),
};

export type { TeamInvitation, TeamMember, TeamRolesResponse };

// ── Legal entities ───────────────────────────────────────────────────────────

export const entitiesApi = {
  list: (org: string) =>
    api<LegalEntity[]>("/legal-entities", { organisationId: org }),
  create: (org: string, input: CreateLegalEntityInput) =>
    api<LegalEntity>("/legal-entities", {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (org: string, id: string, input: Partial<CreateLegalEntityInput> & { status?: "ACTIVE" | "INACTIVE" }) =>
    api<LegalEntity>(`/legal-entities/${id}`, {
      method: "PATCH",
      json: input,
      organisationId: org,
    }),
};

// ── Chart of accounts ────────────────────────────────────────────────────────

export const accountsApi = {
  list: (org: string, entity: string, includeArchived = false) =>
    api<import("./types").LedgerAccount[]>(
      `/legal-entities/${entity}/accounts${query({ includeArchived })}`,
      { organisationId: org },
    ),
  create: (org: string, entity: string, input: CreateAccountInput) =>
    api<import("./types").LedgerAccount>(`/legal-entities/${entity}/accounts`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (
    org: string,
    entity: string,
    id: string,
    input: Partial<CreateAccountInput> & { status?: "ACTIVE" | "ARCHIVED" },
  ) =>
    api<import("./types").LedgerAccount>(
      `/legal-entities/${entity}/accounts/${id}`,
      { method: "PATCH", json: input, organisationId: org },
    ),
  remove: (org: string, entity: string, id: string) =>
    api<void>(`/legal-entities/${entity}/accounts/${id}`, {
      method: "DELETE",
      organisationId: org,
    }),
};

// ── Financial (bank / cash / MoMo) accounts ──────────────────────────────────

export const financialAccountsApi = {
  list: (org: string, entity: string, includeArchived = false) =>
    api<FinancialAccount[]>(
      `/legal-entities/${entity}/financial-accounts${query({ includeArchived })}`,
      { organisationId: org },
    ),
  create: (org: string, entity: string, input: CreateFinancialAccountInput) =>
    api<FinancialAccount>(`/legal-entities/${entity}/financial-accounts`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (
    org: string,
    entity: string,
    id: string,
    input: {
      name?: string;
      institution?: string | null;
      accountNumber?: string | null;
      status?: "ACTIVE" | "ARCHIVED";
    },
  ) =>
    api<FinancialAccount>(
      `/legal-entities/${entity}/financial-accounts/${id}`,
      { method: "PATCH", json: input, organisationId: org },
    ),
  /** Reverses the current opening journal and posts the new figure; "0" removes it. */
  setOpeningBalance: (org: string, entity: string, id: string, input: { amount: string; date: string; reason: string }) =>
    api<FinancialAccount>(`/legal-entities/${entity}/financial-accounts/${id}/opening-balance`, {
      method: "PUT",
      json: input,
      organisationId: org,
    }),
  /** One-way: the opening balance can never change again. */
  lockOpeningBalance: (org: string, entity: string, id: string) =>
    api<FinancialAccount>(`/legal-entities/${entity}/financial-accounts/${id}/opening-balance/lock`, {
      method: "POST",
      organisationId: org,
    }),
};

// ── Transactions ─────────────────────────────────────────────────────────────

export interface TransactionFilters {
  financialAccountId?: string;
  type?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const transactionsApi = {
  import: (org: string, entity: string, input: { financialAccountId?: string; dryRun: boolean; rows: ImportRowInput[] }) =>
    api<ImportResult>(`/legal-entities/${entity}/transactions/import`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  postMany: (org: string, entity: string, ids: string[]) =>
    api<PostManyResult>(`/legal-entities/${entity}/transactions/post-many`, {
      method: "POST",
      json: { ids },
      organisationId: org,
    }),
  list: (org: string, entity: string, filters: TransactionFilters = {}) =>
    api<Paged<Transaction>>(
      `/legal-entities/${entity}/transactions${query({ ...filters })}`,
      { organisationId: org },
    ),
  get: (org: string, entity: string, id: string) =>
    api<Transaction>(`/legal-entities/${entity}/transactions/${id}`, {
      organisationId: org,
    }),
  create: (org: string, entity: string, input: CreateTransactionInput) =>
    api<Transaction>(`/legal-entities/${entity}/transactions`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  post: (org: string, entity: string, id: string) =>
    api<Transaction>(`/legal-entities/${entity}/transactions/${id}/post`, {
      method: "POST",
      organisationId: org,
    }),
  void: (
    org: string,
    entity: string,
    id: string,
    input: { reason: string; date?: string },
  ) =>
    api<Transaction>(`/legal-entities/${entity}/transactions/${id}/void`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (org: string, entity: string, id: string, input: CreateTransactionInput) =>
    api<Transaction>(`/legal-entities/${entity}/transactions/${id}`, {
      method: "PATCH",
      json: input,
      organisationId: org,
    }),
  /** Voids a posted transaction and posts the corrected copy, in one step. */
  correct: (org: string, entity: string, id: string, input: Omit<CreateTransactionInput, "post"> & { reason: string }) =>
    api<Transaction>(`/legal-entities/${entity}/transactions/${id}/correct`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  remove: (org: string, entity: string, id: string) =>
    api<void>(`/legal-entities/${entity}/transactions/${id}`, {
      method: "DELETE",
      organisationId: org,
    }),
  /** Deletes many drafts at once; anything that is not a draft is left alone. */
  removeMany: (org: string, entity: string, ids: string[]) =>
    api<DeleteManyResult>(`/legal-entities/${entity}/transactions/delete-many`, {
      method: "POST",
      json: { ids },
      organisationId: org,
    }),
};

// ── Journals ─────────────────────────────────────────────────────────────────

export interface JournalFilters {
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const journalsApi = {
  list: (org: string, entity: string, filters: JournalFilters = {}) =>
    api<Paged<JournalListItem>>(
      `/legal-entities/${entity}/journals${query({ ...filters })}`,
      { organisationId: org },
    ),
  get: (org: string, entity: string, id: string) =>
    api<Journal>(`/legal-entities/${entity}/journals/${id}`, {
      organisationId: org,
    }),
  create: (org: string, entity: string, input: CreateJournalInput) =>
    api<Journal>(`/legal-entities/${entity}/journals`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  post: (org: string, entity: string, id: string) =>
    api<Journal>(`/legal-entities/${entity}/journals/${id}/post`, {
      method: "POST",
      organisationId: org,
    }),
  reverse: (
    org: string,
    entity: string,
    id: string,
    input: { entryDate?: string; description?: string } = {},
  ) =>
    api<Journal>(`/legal-entities/${entity}/journals/${id}/reverse`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
};

// ── Periods ──────────────────────────────────────────────────────────────────

export const periodsApi = {
  list: (org: string, entity: string) =>
    api<AccountingPeriod[]>(`/legal-entities/${entity}/periods`, {
      organisationId: org,
    }),
  close: (org: string, entity: string, id: string) =>
    api<AccountingPeriod>(
      `/legal-entities/${entity}/periods/${id}/close`,
      { method: "POST", organisationId: org },
    ),
  reopen: (org: string, entity: string, id: string) =>
    api<AccountingPeriod>(
      `/legal-entities/${entity}/periods/${id}/reopen`,
      { method: "POST", organisationId: org },
    ),
};

// ── Reports ──────────────────────────────────────────────────────────────────

export const reportsApi = {
  trialBalance: (
    org: string,
    entity: string,
    params: { asOf?: string; includeZero?: boolean } = {},
  ) =>
    api<TrialBalance>(
      `/legal-entities/${entity}/reports/trial-balance${query({ ...params })}`,
      { organisationId: org },
    ),
  generalLedger: (
    org: string,
    entity: string,
    params: { from?: string; to?: string } = {},
  ) =>
    api<GeneralLedger>(
      `/legal-entities/${entity}/reports/general-ledger${query({ ...params })}`,
      { organisationId: org },
    ),
  accountLedger: (
    org: string,
    entity: string,
    accountId: string,
    params: { from?: string; to?: string; page?: number; pageSize?: number } = {},
  ) =>
    api<AccountLedger>(
      `/legal-entities/${entity}/reports/general-ledger/${accountId}${query({ ...params })}`,
      { organisationId: org },
    ),
};

// ── Contacts ─────────────────────────────────────────────────────────────────

export const contactsApi = {
  list: (
    org: string,
    entity: string,
    params: { role?: "customer" | "supplier"; search?: string; includeArchived?: boolean } = {},
  ) =>
    api<Contact[]>(
      `/legal-entities/${entity}/contacts${query({ ...params })}`,
      { organisationId: org },
    ),
  create: (org: string, entity: string, input: CreateContactInput) =>
    api<Contact>(`/legal-entities/${entity}/contacts`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (
    org: string,
    entity: string,
    id: string,
    input: Partial<CreateContactInput> & { isArchived?: boolean },
  ) =>
    api<Contact>(`/legal-entities/${entity}/contacts/${id}`, {
      method: "PATCH",
      json: input,
      organisationId: org,
    }),
};

// ── Invoices and bills ───────────────────────────────────────────────────────

export type InvoiceDirection = "invoices" | "bills";

export interface InvoiceFilters {
  status?: string;
  contactId?: string;
  overdue?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const invoicesApi = {
  list: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    filters: InvoiceFilters = {},
  ) =>
    api<Paged<InvoiceSummary>>(
      `/legal-entities/${entity}/${direction}${query({ ...filters })}`,
      { organisationId: org },
    ),
  get: (org: string, entity: string, direction: InvoiceDirection, id: string) =>
    api<InvoiceDetail>(`/legal-entities/${entity}/${direction}/${id}`, {
      organisationId: org,
    }),
  create: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    input: CreateInvoiceInput,
  ) =>
    api<InvoiceDetail>(`/legal-entities/${entity}/${direction}`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    id: string,
    input: import("./types").UpdateInvoiceInput,
  ) =>
    api<InvoiceDetail>(`/legal-entities/${entity}/${direction}/${id}`, {
      method: "PATCH",
      json: input,
      organisationId: org,
    }),
  issue: (org: string, entity: string, direction: InvoiceDirection, id: string) =>
    api<InvoiceDetail>(`/legal-entities/${entity}/${direction}/${id}/issue`, {
      method: "POST",
      organisationId: org,
    }),
  void: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    id: string,
    input: { reason: string; date?: string },
  ) =>
    api<InvoiceDetail>(`/legal-entities/${entity}/${direction}/${id}/void`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  recordPayment: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    id: string,
    input: RecordPaymentInput,
  ) =>
    api<InvoiceDetail>(
      `/legal-entities/${entity}/${direction}/${id}/payments`,
      { method: "POST", json: input, organisationId: org },
    ),
  voidPayment: (
    org: string,
    entity: string,
    direction: InvoiceDirection,
    id: string,
    paymentId: string,
  ) =>
    api<InvoiceDetail>(
      `/legal-entities/${entity}/${direction}/${id}/payments/${paymentId}/void`,
      { method: "POST", organisationId: org },
    ),
  remove: (org: string, entity: string, direction: InvoiceDirection, id: string) =>
    api<void>(`/legal-entities/${entity}/${direction}/${id}`, {
      method: "DELETE",
      organisationId: org,
    }),
};

// ── Audit ────────────────────────────────────────────────────────────────────

export interface AuditFilters {
  legalEntityId?: string;
  tableName?: string;
  recordId?: string;
  page?: number;
  pageSize?: number;
}

export const auditApi = {
  list: (org: string, filters: AuditFilters = {}) =>
    api<Paged<AuditLog>>(`/audit-logs${query({ ...filters })}`, {
      organisationId: org,
    }),
};

// ── Projects ─────────────────────────────────────────────────────────────────

export const projectsApi = {
  create: (org: string, entity: string, input: CreateProjectInput) =>
    api<Project>(`/legal-entities/${entity}/projects`, {
      method: "POST",
      json: input,
      organisationId: org,
    }),
  update: (
    org: string,
    entity: string,
    id: string,
    input: Partial<CreateProjectInput> & { status?: Project["status"] },
  ) =>
    api<Project>(`/legal-entities/${entity}/projects/${id}`, {
      method: "PATCH",
      json: input,
      organisationId: org,
    }),
};
