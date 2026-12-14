import { z } from 'zod';
import { moneyString } from '../common/money.js';

const isoDate = z.iso.date('Use a date like 2026-12-31');
const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

/** Like moneyString, but may be negative (an overdrawn bank account) and never zero. */
const signedMoney = z
  .string()
  .trim()
  .regex(
    /^-?\d{1,15}(\.\d{1,2})?$/,
    'Amounts are strings such as "1500.00" or "-250.00", with at most 2 decimal places',
  )
  .refine((v) => !/^-?0+(\.0+)?$/.test(v), 'Leave out a zero opening balance');

// ─── Financial accounts ────────────────────────────────────────────
export const createFinancialAccountSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the account').max(120),
    kind: z.enum(['BANK', 'MOBILE_MONEY', 'CASH']),
    institution: optionalText(120),
    accountNumber: optionalText(40),
    /** Posted as an opening-balance journal against Opening Balance Equity. */
    openingBalance: z
      .object({ amount: signedMoney, date: isoDate })
      .strict()
      .optional(),
  })
  .strict();

export const updateFinancialAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    institution: optionalText(120),
    accountNumber: optionalText(40),
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).length > 0,
    'Send at least one field to change',
  );

/** Replaces the opening balance: the old opening journal is reversed and a new one posted. */
export const setOpeningBalanceSchema = z
  .object({
    /** "0" removes the opening balance. */
    amount: z
      .string()
      .trim()
      .regex(
        /^-?\d{1,15}(\.\d{1,2})?$/,
        'Amounts are strings such as "1500.00" or "-250.00", with at most 2 decimal places',
      ),
    date: isoDate,
    reason: z.string().trim().min(1, 'Say why the opening balance is changing').max(500),
  })
  .strict();

export const listFinancialAccountsQuerySchema = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

// ─── Transactions ──────────────────────────────────────────────────
const transactionFields = z.object({
  type: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']),
  transactionDate: isoDate,
  description: z.string().trim().min(1, 'Describe the transaction').max(500),
  reference: optionalText(100),
  counterparty: optionalText(200),
  amount: moneyString.refine(
    (v) => !/^0+(\.0+)?$/.test(v),
    'The amount must be above zero',
  ),
  financialAccountId: z.uuid(),
  /** Income and expenses: the account on the other side (revenue, expense, ...). */
  categoryAccountId: z.uuid().optional(),
  /** Transfers: where the money goes. */
  toFinancialAccountId: z.uuid().optional(),
  /** Income and expenses only: the project to tag. */
  projectId: z.uuid().optional(),
  /** Post straight away (needs transactions.post). */
  post: z.boolean().default(false),
});

type TransactionFields = z.output<typeof transactionFields>;

/** Transfers need a destination and no category; income and expenses the reverse. */
function checkTransaction(v: TransactionFields, ctx: z.RefinementCtx) {
  if (v.type === 'TRANSFER') {
    if (!v.toFinancialAccountId)
      ctx.addIssue({
        code: 'custom',
        path: ['toFinancialAccountId'],
        message: 'Choose the account the money goes to',
      });
    if (v.categoryAccountId)
      ctx.addIssue({
        code: 'custom',
        path: ['categoryAccountId'],
        message: 'Transfers have no category',
      });
    if (v.projectId)
      ctx.addIssue({
        code: 'custom',
        path: ['projectId'],
        message: 'Transfers belong to no project',
      });
    if (v.toFinancialAccountId === v.financialAccountId)
      ctx.addIssue({
        code: 'custom',
        path: ['toFinancialAccountId'],
        message: 'Choose two different accounts',
      });
  } else {
    if (!v.categoryAccountId)
      ctx.addIssue({
        code: 'custom',
        path: ['categoryAccountId'],
        message: 'Choose a category account',
      });
    if (v.toFinancialAccountId)
      ctx.addIssue({
        code: 'custom',
        path: ['toFinancialAccountId'],
        message: 'Only transfers have a destination account',
      });
  }
}

export const createTransactionSchema = transactionFields
  .strict()
  .superRefine(checkTransaction);

/** A draft is edited by sending it whole again, as when it was created. */
export const updateTransactionSchema = createTransactionSchema;

/** Correcting a posted transaction: voids it and posts this corrected copy in one step. */
export const correctTransactionSchema = transactionFields
  .omit({ post: true })
  .extend({
    reason: z.string().trim().min(1, 'Say what was wrong').max(500),
    /** Date of the reversing journal; defaults to the original transaction's date. */
    voidDate: isoDate.optional(),
  })
  .strict()
  .superRefine((v, ctx) => checkTransaction({ ...v, post: true }, ctx));

export const voidTransactionSchema = z
  .object({
    reason: z.string().trim().min(1, 'Say why it is voided').max(500),
    /** Date of the reversing journal; defaults to the transaction's date. */
    date: isoDate.optional(),
  })
  .strict();

export const listTransactionsQuerySchema = z.object({
  financialAccountId: z.uuid().optional(),
  type: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']).optional(),
  status: z.enum(['DRAFT', 'POSTED', 'VOIDED']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

// ─── Import ─────────────────────────────────────────────────────────
/** The most rows one import takes; bigger files are split by the person importing. */
export const IMPORT_MAX_ROWS = 2000;

const importRowSchema = z
  .object({
    /** The row's line in the file, so problems can be pointed at. */
    line: z.number().int().min(1).max(10_000_000),
    direction: z.enum(['IN', 'OUT']),
    transactionDate: isoDate,
    description: z.string().trim().min(1, 'Describe the transaction').max(500),
    reference: optionalText(100),
    counterparty: optionalText(200),
    amount: moneyString.refine(
      (v) => !/^0+(\.0+)?$/.test(v),
      'The amount must be above zero',
    ),
    /** Income or expense: the other side of the entry. Checked per row, so a dry run can name what is missing. */
    categoryAccountId: z.uuid().optional(),
    /** A transfer: the bank, MoMo or cash account on the other side. */
    otherFinancialAccountId: z.uuid().optional(),
    projectId: z.uuid().optional(),
    /** The bank, MoMo or cash account this row belongs to, when one file holds several. */
    financialAccountId: z.uuid().optional(),
  })
  .strict();

export const importTransactionsSchema = z
  .object({
    /** The account for rows that name none (a bank, MoMo or cash statement). */
    financialAccountId: z.uuid().optional(),
    /** Check every row and report, without saving anything. */
    dryRun: z.boolean().default(false),
    rows: z
      .array(importRowSchema)
      .min(1, 'There are no rows to import')
      .max(IMPORT_MAX_ROWS, `Import at most ${IMPORT_MAX_ROWS} rows at a time`),
  })
  .strict();

export const postManyTransactionsSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(IMPORT_MAX_ROWS) })
  .strict();

export type CreateFinancialAccountInput = z.output<
  typeof createFinancialAccountSchema
>;
export type SetOpeningBalanceInput = z.output<typeof setOpeningBalanceSchema>;
export type UpdateFinancialAccountInput = z.output<
  typeof updateFinancialAccountSchema
>;
export type ListFinancialAccountsQuery = z.output<
  typeof listFinancialAccountsQuerySchema
>;
export type CorrectTransactionInput = z.output<typeof correctTransactionSchema>;
export type CreateTransactionInput = z.output<typeof createTransactionSchema>;
export type VoidTransactionInput = z.output<typeof voidTransactionSchema>;
export type ListTransactionsQuery = z.output<
  typeof listTransactionsQuerySchema
>;
export type ImportTransactionsInput = z.output<typeof importTransactionsSchema>;
export type ImportRow = ImportTransactionsInput['rows'][number];
export type PostManyTransactionsInput = z.output<
  typeof postManyTransactionsSchema
>;
