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
  'accounts.opening_balance': 'Set, change and lock opening balances',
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
  'receivables.manage': 'Manage customers and prepare draft invoices',
  'receivables.issue': 'Issue and void invoices and record customer payments',
  'payables.view': 'View suppliers, bills and what the company owes',
  'payables.manage': 'Manage suppliers and prepare draft bills',
  'payables.issue': 'Approve and void bills and record supplier payments',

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
      'receivables.issue',
      'payables.manage',
      'payables.issue',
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
    // Existing organisations got this role from migrations 20261208130000_data_entry_role and
    // 20261208140000_custom_roles: keep the two in step with this list.
    key: 'data_entry',
    name: 'Data entry',
    description: 'Prepares draft transactions, invoices and bills for someone else to post; no reports or team access',
    permissions: [
      'accounts.view',
      'transactions.view',
      'transactions.create',
      // The transaction form lists ledger accounts to categorise against.
      'accounting.view',
      'projects.view',
      'receivables.view',
      'receivables.manage',
      'payables.view',
      'payables.manage',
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
    keys: ['accounts.view', 'accounts.manage', 'accounts.opening_balance', 'transactions.view', 'transactions.create', 'transactions.approve', 'transactions.post'],
  },
  {
    label: 'Accounting',
    keys: ['accounting.view', 'accounting.manage', 'journals.post', 'periods.close'],
  },
  {
    label: 'Sales and purchases',
    keys: [
      'receivables.view',
      'receivables.manage',
      'receivables.issue',
      'payables.view',
      'payables.manage',
      'payables.issue',
      'payments.request',
      'payments.approve',
      'procurement.manage',
    ],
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

/**
 * What each permission needs to be usable: the screens behind an action also read other
 * data. Roles are saved with these added, so a custom role can never be half-working.
 */
export const PERMISSION_REQUIRES: Partial<Record<PermissionKey, readonly PermissionKey[]>> = {
  'users.invite': ['users.view'],
  'users.manage': ['users.view'],
  'roles.manage': ['users.view'],
  'accounts.manage': ['accounts.view'],
  'accounts.opening_balance': ['accounts.manage', 'accounting.view'],
  'transactions.create': ['transactions.view', 'accounts.view', 'accounting.view'],
  'transactions.approve': ['transactions.view'],
  'transactions.post': ['transactions.view', 'accounting.view'],
  'accounting.manage': ['accounting.view'],
  'journals.post': ['accounting.view'],
  'periods.close': ['accounting.view'],
  'projects.manage': ['projects.view'],
  'budgets.manage': ['projects.view'],
  'receivables.manage': ['receivables.view', 'accounting.view'],
  'receivables.issue': ['receivables.manage'],
  'payables.manage': ['payables.view', 'accounting.view'],
  'payables.issue': ['payables.manage'],
  'imports.manage': ['transactions.create'],
  'reconciliation.manage': ['accounts.view', 'transactions.view'],
  'documents.manage': ['documents.view'],
};

/** The given permissions plus everything they need, transitively. */
export function withRequiredPermissions(keys: Iterable<PermissionKey>): PermissionKey[] {
  const result = new Set<PermissionKey>();
  const visit = (key: PermissionKey) => {
    if (result.has(key)) return;
    result.add(key);
    PERMISSION_REQUIRES[key]?.forEach(visit);
  };
  [...keys].forEach(visit);
  return [...result].sort();
}
