import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

/**
 * Money arrives as a string ("1500.00"), never a JSON number, so no value ever passes through
 * a JavaScript float (PRD §7.3 rule 9). Up to 15 digits before the point and 2 after.
 */
export const moneyString = z
  .string()
  .trim()
  .regex(
    /^\d{1,15}(\.\d{1,2})?$/,
    'Amounts are strings such as "1500.00", with at most 2 decimal places',
  );

/** Decimal → "1500.00". */
export function formatMoney(
  value: Prisma.Decimal | null | undefined,
): string | null {
  return value == null ? null : value.toFixed(2);
}
