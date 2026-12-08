import { z } from 'zod';

const optionalText = (max: number) =>
  z.string().trim().min(1).max(max).nullable().optional();

const fields = {
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(200, 'Name must be at most 200 characters'),
  legalName: optionalText(300),
  registrationNumber: optionalText(100),
  taxId: optionalText(100),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a two-letter country code, e.g. GH'),
  baseCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code, e.g. GHS'),
  fiscalYearStartMonth: z.int().min(1).max(12),
};

export const createLegalEntitySchema = z.object({
  name: fields.name,
  legalName: fields.legalName,
  registrationNumber: fields.registrationNumber,
  taxId: fields.taxId,
  countryCode: fields.countryCode.optional(),
  baseCurrency: fields.baseCurrency.optional(),
  fiscalYearStartMonth: fields.fiscalYearStartMonth.optional(),
});

export const updateLegalEntitySchema = z
  .object({
    name: fields.name.optional(),
    legalName: fields.legalName,
    registrationNumber: fields.registrationNumber,
    taxId: fields.taxId,
    countryCode: fields.countryCode.optional(),
    // Base currency is fixed once created: changing it would misstate existing records.
    fiscalYearStartMonth: fields.fiscalYearStartMonth.optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).length > 0,
    'Send at least one field to change',
  );

export const legalEntityIdSchema = z.uuid('Not a valid id');

export type CreateLegalEntityInput = z.output<typeof createLegalEntitySchema>;
export type UpdateLegalEntityInput = z.output<typeof updateLegalEntitySchema>;
