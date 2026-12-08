/**
 * Every permission LedgerFlow knows about. Synced into the `permissions` table at startup.
 * Keys are stable: rename only with a migration that updates role_permissions.
 */
export const PERMISSIONS = {
  // Administration
  'organisation.manage': 'Edit organisation details and settings',
  'entities.manage': 'Create and edit legal entities',
  'users.view': 'See members of the organisation',
  'users.invite': 'Invite new members',
  'users.manage': 'Change or remove members and their access',
  'roles.manage': 'Create and edit roles',
  'audit.view': 'View the audit history',

  // Financial accounts and transactions
  'accounts.view': 'View bank, cash and mobile money accounts',
  'accounts.manage': 'Create and edit financial accounts',
  'transactions.view': 'View transactions',
  'transactions.create': 'Record and submit transactions',
  'transactions.approve': 'Approve or reject transactions',
  'transactions.post': 'Post approved transactions to the ledger',

  // Accounting
  'accounting.view': 'View the chart of accounts, journals and ledger',
  'accounting.manage': 'Edit the chart of accounts',
  'journals.post': 'Post and reverse manual journals',
  'periods.close': 'Close and reopen accounting periods',

  // Projects and budgets
  'projects.view': 'View projects',
  'projects.manage': 'Create and edit projects',
  'budgets.manage': 'Create and revise budgets',

  // Operational finance
  'payments.request': 'Create payment requests',
  'payments.approve': 'Approve payment requests',
  'procurement.manage': 'Create and edit purchase orders',
  'receivables.view': 'View customers, invoices and what customers owe',
  'receivables.manage': 'Manage customers and customer invoices',
  'payables.view': 'View suppliers, bills and what the company owes',
  'payables.manage': 'Manage suppliers and supplier invoices',

  // Data
  'imports.manage': 'Import Excel and CSV files',
  'reconciliation.manage': 'Upload statements and reconcile accounts',
  'documents.view': 'View supporting documents',
  'documents.manage': 'Upload and remove supporting documents',
  'reports.view': 'View and export financial reports',
} as const satisfies Record<string, string>;

export type PermissionKey = keyof typeof PERMISSIONS;

const ALL = Object.keys(PERMISSIONS) as PermissionKey[];
const VIEW = ALL.filter((k) => k.endsWith('.view'));

export interface SystemRoleDefinition {
  key: string;
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

/** Roles every new organisation starts with. Organisations can add their own later. */
export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    key: 'owner',
    name: 'Owner',
    description: 'Full control, including the organisation itself',
    permissions: ALL,
  },
  {
    key: 'admin',
    name: 'Administrator',
    description: 'Manages users, companies and settings, and all finance work',
    permissions: ALL.filter((k) => k !== 'organisation.manage'),
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Records, posts and reports on financial activity',
    permissions: [
      ...VIEW,
      'accounts.manage',
      'transactions.create',
      'transactions.post',
      'accounting.manage',
      'journals.post',
      'periods.close',
      'budgets.manage',
      'payments.request',
      'procurement.manage',
      'receivables.manage',
      'payables.manage',
      'imports.manage',
      'reconciliation.manage',
      'documents.manage',
    ],
  },
  {
    key: 'approver',
    name: 'Approver',
    description: 'Reviews and approves transactions and payment requests',
    permissions: [...VIEW, 'transactions.approve', 'payments.approve'],
  },
  {
    // Keep in step with the backfill in migration 20261208130000_data_entry_role.
    key: 'data_entry',
    name: 'Data entry',
    description: 'Records transactions as drafts for someone else to post; no reports or team access',
    permissions: [
      'accounts.view',
      'transactions.view',
      'transactions.create',
      // The transaction form lists ledger accounts to categorise against.
      'accounting.view',
      'projects.view',
      'receivables.view',
      'payables.view',
      'payments.request',
      'documents.view',
      'documents.manage',
    ],
  },
  {
    key: 'viewer',
    name: 'Viewer',
    description: 'Read-only access',
    permissions: VIEW,
  },
];

export const OWNER_ROLE_KEY = 'owner';

/** How the Team & roles screen groups permissions. Every permission is in exactly one group. */
export const PERMISSION_GROUPS: readonly { label: string; keys: readonly PermissionKey[] }[] = [
  {
    label: 'Administration',
    keys: ['organisation.manage', 'entities.manage', 'users.view', 'users.invite', 'users.manage', 'roles.manage', 'audit.view'],
  },
  {
    label: 'Money',
    keys: ['accounts.view', 'accounts.manage', 'transactions.view', 'transactions.create', 'transactions.approve', 'transactions.post'],
  },
  {
    label: 'Accounting',
    keys: ['accounting.view', 'accounting.manage', 'journals.post', 'periods.close'],
  },
  {
    label: 'Sales and purchases',
    keys: ['receivables.view', 'receivables.manage', 'payables.view', 'payables.manage', 'payments.request', 'payments.approve', 'procurement.manage'],
  },
  {
    label: 'Projects and budgets',
    keys: ['projects.view', 'projects.manage', 'budgets.manage'],
  },
  {
    label: 'Data and reports',
    keys: ['reports.view', 'imports.manage', 'reconciliation.manage', 'documents.view', 'documents.manage'],
  },
];
