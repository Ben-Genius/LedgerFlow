import { z } from 'zod';
import { Decimal, moneyString } from '../../common/money.js';

const isoDate = z.iso.date('Use a date like 2026-12-31');

export const journalLineSchema = z
  .object({
    accountId: z.uuid('Not a valid account id'),
    description: z.string().trim().max(500).nullable().optional(),
    debit: moneyString.optional(),
    credit: moneyString.optional(),
    /** Tags the line to a project. */
    projectId: z.uuid('Not a valid project id').nullable().optional(),
  })
  .strict()
  .refine((l) => {
    const debit = new Decimal(l.debit ?? '0');
    const credit = new Decimal(l.credit ?? '0');
    return debit.gt(0) !== credit.gt(0);
  }, 'Each line needs either a debit or a credit above zero, not both');

const lines = z
  .array(journalLineSchema)
  .min(2, 'A journal needs at least two lines')
  .max(500, 'A journal can have at most 500 lines');

const description = z.string().trim().min(1, 'Describe the journal').max(500);
const reference = z.string().trim().max(100).nullable().optional();

export const createJournalSchema = z
  .object({
    entryDate: isoDate,
    description,
    reference,
    lines,
    /** Post straight away instead of saving a draft. */
    post: z.boolean().default(false),
  })
  .strict();

export const updateJournalSchema = z
  .object({
    entryDate: isoDate.optional(),
    description: description.optional(),
    reference,
    /** Replaces all lines of the draft. */
    lines: lines.optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).length > 0,
    'Send at least one field to change',
  );

export const reverseJournalSchema = z
  .object({
    /** Defaults to the original journal's date. */
    entryDate: isoDate.optional(),
    description: description.optional(),
  })
  .strict();

export const listJournalsQuerySchema = z.object({
  status: z.enum(['DRAFT', 'POSTED']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type JournalLineInput = z.output<typeof journalLineSchema>;
export type CreateJournalInput = z.output<typeof createJournalSchema>;
export type UpdateJournalInput = z.output<typeof updateJournalSchema>;
export type ReverseJournalInput = z.output<typeof reverseJournalSchema>;
export type ListJournalsQuery = z.output<typeof listJournalsQuerySchema>;
