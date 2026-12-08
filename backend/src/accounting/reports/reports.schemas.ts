import { z } from 'zod';

const isoDate = z.iso.date('Use a date like 2026-12-31');

export const trialBalanceQuerySchema = z.object({
  /** Balances include posted journals dated on or before this day. Defaults to today. */
  asOf: isoDate.optional(),
  /** Also list postable accounts whose balance is zero. */
  includeZero: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

const range = {
  /** Defaults to the first day of the `to` month. */
  from: isoDate.optional(),
  /** Defaults to today. */
  to: isoDate.optional(),
};

const ordered = (v: { from?: string; to?: string }) =>
  !v.from || !v.to || v.from <= v.to;
const orderedMessage = { message: '"from" must be on or before "to"' };

export const generalLedgerQuerySchema = z
  .object(range)
  .refine(ordered, orderedMessage);

export const accountLedgerQuerySchema = z
  .object({
    ...range,
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(100),
  })
  .refine(ordered, orderedMessage);

export type TrialBalanceQuery = z.output<typeof trialBalanceQuerySchema>;
export type GeneralLedgerQuery = z.output<typeof generalLedgerQuerySchema>;
export type AccountLedgerQuery = z.output<typeof accountLedgerQuerySchema>;
