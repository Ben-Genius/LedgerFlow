import { z } from 'zod';

const code = z
  .string()
  .trim()
  .regex(
    /^[0-9A-Za-z][0-9A-Za-z.-]{0,19}$/,
    'Code must be 1–20 letters, digits, dots or hyphens, starting with a letter or digit',
  );
const name = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(200, 'Name must be at most 200 characters');
const description = z.string().trim().max(500).nullable().optional();
const accountType = z.enum([
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
]);
const normalBalance = z.enum(['DEBIT', 'CREDIT']);

export const createAccountSchema = z
  .object({
    code,
    name,
    description,
    /** Required for a top-level account; taken from the parent otherwise. */
    type: accountType.optional(),
    parentId: z.uuid().nullable().optional(),
    /** A header groups other accounts and cannot be posted to. */
    isHeader: z.boolean().default(false),
    /** Only for contra accounts; defaults from the type. */
    normalBalance: normalBalance.optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code, e.g. USD')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => v.type || v.parentId, {
    message: 'Choose a type for a top-level account',
    path: ['type'],
  });

export const updateAccountSchema = z
  .object({
    code: code.optional(),
    name: name.optional(),
    description,
    /** Null moves the account to the top level. */
    parentId: z.uuid().nullable().optional(),
    isHeader: z.boolean().optional(),
    normalBalance: normalBalance.optional(),
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).length > 0,
    'Send at least one field to change',
  );

export const listAccountsQuerySchema = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type CreateAccountInput = z.output<typeof createAccountSchema>;
export type UpdateAccountInput = z.output<typeof updateAccountSchema>;
export type ListAccountsQuery = z.output<typeof listAccountsQuerySchema>;
