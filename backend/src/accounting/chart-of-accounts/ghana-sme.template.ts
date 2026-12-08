import type {
  AccountType,
  NormalBalance,
} from '../../generated/prisma/enums.js';

/**
 * Accounts the posting engine looks up by key rather than by code, so companies can renumber
 * their chart freely. Every template must define each of these exactly once.
 */
export const SYSTEM_ACCOUNT_KEYS = [
  // Headers that new bank, mobile money and cash accounts are created under (PRD §5.1).
  'cash_header',
  'bank_header',
  'mobile_money_header',
  'accounts_receivable',
  'retention_receivable',
  'staff_advances',
  'vat_input',
  'withholding_tax_receivable',
  'accounts_payable',
  'vat_output',
  'levies_payable',
  'withholding_tax_payable',
  'customer_advances',
  'retained_earnings',
  'opening_balance_equity',
  'bank_charges',
  'mobile_money_charges',
  'fx_gain',
  'fx_loss',
] as const;

export type SystemAccountKey = (typeof SYSTEM_ACCOUNT_KEYS)[number];

export interface TemplateAccount {
  code: string;
  name: string;
  type: AccountType;
  /** Defaults from the type; set only for contra accounts. */
  normalBalance?: NormalBalance;
  /** Header accounts group others and cannot be posted to. */
  header?: boolean;
  parent?: string;
  systemKey?: SystemAccountKey;
  description?: string;
}

export function defaultNormalBalance(type: AccountType): NormalBalance {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
}

/**
 * Starting chart for a Ghanaian small or medium business, including project-based and
 * construction companies. Structured along IFRS for SMEs lines. Companies adapt it after
 * registration; nothing here is mandatory except the system accounts.
 *
 * Cash, bank and mobile money are headers: each financial account a company registers gets
 * its own ledger account underneath them.
 */
export const GHANA_SME_TEMPLATE: readonly TemplateAccount[] = [
  // 1 — Assets
  { code: '1000', name: 'Assets', type: 'ASSET', header: true },
  {
    code: '1100',
    name: 'Current Assets',
    type: 'ASSET',
    header: true,
    parent: '1000',
  },
  {
    code: '1110',
    name: 'Cash on Hand',
    type: 'ASSET',
    header: true,
    parent: '1100',
    systemKey: 'cash_header',
    description: 'Petty cash and office cash accounts',
  },
  {
    code: '1120',
    name: 'Bank Accounts',
    type: 'ASSET',
    header: true,
    parent: '1100',
    systemKey: 'bank_header',
  },
  {
    code: '1130',
    name: 'Mobile Money',
    type: 'ASSET',
    header: true,
    parent: '1100',
    systemKey: 'mobile_money_header',
    description: 'MTN MoMo, Telecel Cash, AT Money and similar wallets',
  },
  {
    code: '1200',
    name: 'Accounts Receivable',
    type: 'ASSET',
    parent: '1100',
    systemKey: 'accounts_receivable',
  },
  {
    code: '1210',
    name: 'Retention Receivable',
    type: 'ASSET',
    parent: '1100',
    systemKey: 'retention_receivable',
    description: 'Contract retentions held by clients',
  },
  {
    code: '1220',
    name: 'Staff Advances',
    type: 'ASSET',
    parent: '1100',
    systemKey: 'staff_advances',
  },
  { code: '1230', name: 'Prepayments', type: 'ASSET', parent: '1100' },
  {
    code: '1240',
    name: 'VAT Recoverable',
    type: 'ASSET',
    parent: '1100',
    systemKey: 'vat_input',
    description: 'Input VAT on purchases',
  },
  {
    code: '1250',
    name: 'Withholding Tax Receivable',
    type: 'ASSET',
    parent: '1100',
    systemKey: 'withholding_tax_receivable',
    description: 'Tax withheld by customers, creditable against income tax',
  },
  {
    code: '1500',
    name: 'Non-Current Assets',
    type: 'ASSET',
    header: true,
    parent: '1000',
  },
  { code: '1510', name: 'Land and Buildings', type: 'ASSET', parent: '1500' },
  { code: '1520', name: 'Plant and Machinery', type: 'ASSET', parent: '1500' },
  { code: '1530', name: 'Motor Vehicles', type: 'ASSET', parent: '1500' },
  {
    code: '1540',
    name: 'Office Equipment and Furniture',
    type: 'ASSET',
    parent: '1500',
  },
  {
    code: '1590',
    name: 'Accumulated Depreciation',
    type: 'ASSET',
    normalBalance: 'CREDIT',
    parent: '1500',
    description: 'Contra asset',
  },

  // 2 — Liabilities
  { code: '2000', name: 'Liabilities', type: 'LIABILITY', header: true },
  {
    code: '2100',
    name: 'Current Liabilities',
    type: 'LIABILITY',
    header: true,
    parent: '2000',
  },
  {
    code: '2110',
    name: 'Accounts Payable',
    type: 'LIABILITY',
    parent: '2100',
    systemKey: 'accounts_payable',
  },
  { code: '2120', name: 'Accrued Expenses', type: 'LIABILITY', parent: '2100' },
  {
    code: '2130',
    name: 'VAT Payable',
    type: 'LIABILITY',
    parent: '2100',
    systemKey: 'vat_output',
    description: 'Output VAT on sales',
  },
  {
    code: '2140',
    name: 'NHIL and GETFund Levies Payable',
    type: 'LIABILITY',
    parent: '2100',
    systemKey: 'levies_payable',
  },
  { code: '2150', name: 'PAYE Payable', type: 'LIABILITY', parent: '2100' },
  {
    code: '2160',
    name: 'SSNIT Contributions Payable',
    type: 'LIABILITY',
    parent: '2100',
  },
  {
    code: '2170',
    name: 'Withholding Tax Payable',
    type: 'LIABILITY',
    parent: '2100',
    systemKey: 'withholding_tax_payable',
    description: 'Tax withheld from suppliers, due to GRA',
  },
  {
    code: '2180',
    name: 'Corporate Income Tax Payable',
    type: 'LIABILITY',
    parent: '2100',
  },
  {
    code: '2190',
    name: 'Customer Advances',
    type: 'LIABILITY',
    parent: '2100',
    systemKey: 'customer_advances',
    description: 'Mobilisation and other advance payments from customers',
  },
  {
    code: '2500',
    name: 'Non-Current Liabilities',
    type: 'LIABILITY',
    header: true,
    parent: '2000',
  },
  { code: '2510', name: 'Long-Term Loans', type: 'LIABILITY', parent: '2500' },

  // 3 — Equity
  { code: '3000', name: 'Equity', type: 'EQUITY', header: true },
  { code: '3100', name: 'Stated Capital', type: 'EQUITY', parent: '3000' },
  {
    code: '3200',
    name: 'Retained Earnings',
    type: 'EQUITY',
    parent: '3000',
    systemKey: 'retained_earnings',
  },
  {
    code: '3300',
    name: 'Opening Balance Equity',
    type: 'EQUITY',
    parent: '3000',
    systemKey: 'opening_balance_equity',
    description:
      'Balancing entry for opening balances; clear it once opening figures are confirmed',
  },
  {
    code: '3400',
    name: 'Owner Drawings',
    type: 'EQUITY',
    normalBalance: 'DEBIT',
    parent: '3000',
    description: 'Contra equity',
  },

  // 4 — Revenue
  { code: '4000', name: 'Revenue', type: 'REVENUE', header: true },
  { code: '4100', name: 'Sales Revenue', type: 'REVENUE', parent: '4000' },
  { code: '4200', name: 'Contract Revenue', type: 'REVENUE', parent: '4000' },
  { code: '4300', name: 'Service Revenue', type: 'REVENUE', parent: '4000' },
  { code: '4800', name: 'Other Income', type: 'REVENUE', parent: '4000' },
  {
    code: '4900',
    name: 'Foreign Exchange Gains',
    type: 'REVENUE',
    parent: '4000',
    systemKey: 'fx_gain',
  },

  // 5 — Cost of sales
  { code: '5000', name: 'Cost of Sales', type: 'EXPENSE', header: true },
  { code: '5100', name: 'Direct Materials', type: 'EXPENSE', parent: '5000' },
  {
    code: '5200',
    name: 'Subcontractor Costs',
    type: 'EXPENSE',
    parent: '5000',
  },
  { code: '5300', name: 'Direct Labour', type: 'EXPENSE', parent: '5000' },
  { code: '5400', name: 'Equipment Hire', type: 'EXPENSE', parent: '5000' },
  {
    code: '5500',
    name: 'Freight and Haulage',
    type: 'EXPENSE',
    parent: '5000',
  },

  // 6 — Operating expenses
  { code: '6000', name: 'Operating Expenses', type: 'EXPENSE', header: true },
  { code: '6100', name: 'Salaries and Wages', type: 'EXPENSE', parent: '6000' },
  {
    code: '6110',
    name: 'SSNIT Employer Contributions',
    type: 'EXPENSE',
    parent: '6000',
  },
  { code: '6200', name: 'Rent', type: 'EXPENSE', parent: '6000' },
  {
    code: '6300',
    name: 'Electricity and Water',
    type: 'EXPENSE',
    parent: '6000',
  },
  { code: '6400', name: 'Fuel and Transport', type: 'EXPENSE', parent: '6000' },
  {
    code: '6500',
    name: 'Repairs and Maintenance',
    type: 'EXPENSE',
    parent: '6000',
  },
  { code: '6600', name: 'Professional Fees', type: 'EXPENSE', parent: '6000' },
  {
    code: '6700',
    name: 'Bank Charges',
    type: 'EXPENSE',
    parent: '6000',
    systemKey: 'bank_charges',
  },
  {
    code: '6710',
    name: 'Mobile Money Charges',
    type: 'EXPENSE',
    parent: '6000',
    systemKey: 'mobile_money_charges',
    description: 'MoMo transfer fees and the electronic transfer levy',
  },
  { code: '6800', name: 'Office Supplies', type: 'EXPENSE', parent: '6000' },
  {
    code: '6810',
    name: 'Telephone and Internet',
    type: 'EXPENSE',
    parent: '6000',
  },
  { code: '6820', name: 'Insurance', type: 'EXPENSE', parent: '6000' },
  { code: '6900', name: 'Depreciation', type: 'EXPENSE', parent: '6000' },
  {
    code: '6950',
    name: 'Foreign Exchange Losses',
    type: 'EXPENSE',
    parent: '6000',
    systemKey: 'fx_loss',
  },
  { code: '6990', name: 'Sundry Expenses', type: 'EXPENSE', parent: '6000' },

  // 7–8 — Finance costs and tax
  { code: '7000', name: 'Finance Costs', type: 'EXPENSE', header: true },
  { code: '7100', name: 'Interest Expense', type: 'EXPENSE', parent: '7000' },
  { code: '8000', name: 'Income Tax', type: 'EXPENSE', header: true },
  {
    code: '8100',
    name: 'Corporate Income Tax Expense',
    type: 'EXPENSE',
    parent: '8000',
  },
];
