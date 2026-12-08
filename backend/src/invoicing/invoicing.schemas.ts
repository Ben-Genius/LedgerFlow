import { z } from 'zod';
import { moneyString } from '../common/money.js';

const isoDate = z.iso.date('Use a date like 2026-12-31');
const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');
const notZero = (v: string) => !/^0+(\.0+)?$/.test(v);

// ─── Contacts ──────────────────────────────────────────────────────
const contactFields = {
  name: z.string().trim().min(1, 'Name the contact').max(200),
  isCustomer: z.boolean(),
  isSupplier: z.boolean(),
  email: z.email().max(254).nullable().optional(),
  phone: optionalText(40),
  taxId: optionalText(40),
  address: optionalText(500),
  paymentTermsDays: z.number().int().min(0).max(365),
};

export const createContactSchema = z
  .object({
    ...contactFields,
    isCustomer: contactFields.isCustomer.default(false),
    isSupplier: contactFields.isSupplier.default(false),
    paymentTermsDays: contactFields.paymentTermsDays.default(30),
  })
  .strict()
  .refine((v) => v.isCustomer || v.isSupplier, 'A contact is a customer, a supplier or both');

export const updateContactSchema = z
  .object({
    name: contactFields.name.optional(),
    isCustomer: contactFields.isCustomer.optional(),
    isSupplier: contactFields.isSupplier.optional(),
    email: contactFields.email,
    phone: contactFields.phone,
    taxId: contactFields.taxId,
    address: contactFields.address,
    paymentTermsDays: contactFields.paymentTermsDays.optional(),
    isArchived: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change');

export const listContactsQuerySchema = z.object({
  role: z.enum(['customer', 'supplier']).optional(),
  search: z.string().trim().max(100).optional(),
  includeArchived: flag,
});

// ─── Invoices and bills ────────────────────────────────────────────
const lineSchema = z
  .object({
    description: z.string().trim().min(1, 'Describe the line').max(500),
    /** Revenue account on invoices; expense or asset account on bills. */
    accountId: z.uuid(),
    quantity: z
      .string()
      .trim()
      .regex(/^\d{1,12}(\.\d{1,4})?$/, 'Quantities are strings such as "1" or "2.5"')
      .refine(notZero, 'The quantity must be above zero')
      .default('1'),
    unitPrice: moneyString,
    /** Tags the line, and its posting, to a project. */
    projectId: z.uuid().nullable().optional(),
  })
  .strict();

const lines = z
  .array(lineSchema)
  .min(1, 'Add at least one line')
  .max(200, 'At most 200 lines');

export const createInvoiceSchema = z
  .object({
    contactId: z.uuid(),
    issueDate: isoDate,
    /** Defaults to the issue date plus the contact's payment terms. */
    dueDate: isoDate.optional(),
    reference: optionalText(100),
    notes: optionalText(1000),
    lines,
    /** Issue straight away instead of saving a draft. */
    issue: z.boolean().default(false),
  })
  .strict()
  .refine((v) => !v.dueDate || v.dueDate >= v.issueDate, {
    message: 'The due date cannot be before the issue date',
    path: ['dueDate'],
  });

export const updateInvoiceSchema = z
  .object({
    contactId: z.uuid().optional(),
    issueDate: isoDate.optional(),
    dueDate: isoDate.optional(),
    reference: optionalText(100),
    notes: optionalText(1000),
    /** Replaces every line of the draft. */
    lines: lines.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change');

export const voidInvoiceSchema = z
  .object({
    reason: z.string().trim().min(1, 'Say why it is voided').max(500),
    /** Date of the reversing journal; defaults to the issue date. */
    date: isoDate.optional(),
  })
  .strict();

export const recordPaymentSchema = z
  .object({
    /** The bank, MoMo or cash account the money went into or came out of. */
    financialAccountId: z.uuid(),
    paymentDate: isoDate,
    amount: moneyString.refine(notZero, 'The amount must be above zero'),
    reference: optionalText(100),
  })
  .strict();

export const listInvoicesQuerySchema = z.object({
  status: z.enum(['DRAFT', 'ISSUED', 'PAID', 'VOIDED']).optional(),
  contactId: z.uuid().optional(),
  /** Only issued invoices past their due date. */
  overdue: flag,
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type CreateContactInput = z.output<typeof createContactSchema>;
export type UpdateContactInput = z.output<typeof updateContactSchema>;
export type ListContactsQuery = z.output<typeof listContactsQuerySchema>;
export type InvoiceLineInput = z.output<typeof lineSchema>;
export type CreateInvoiceInput = z.output<typeof createInvoiceSchema>;
export type UpdateInvoiceInput = z.output<typeof updateInvoiceSchema>;
export type VoidInvoiceInput = z.output<typeof voidInvoiceSchema>;
export type RecordPaymentInput = z.output<typeof recordPaymentSchema>;
export type ListInvoicesQuery = z.output<typeof listInvoicesQuerySchema>;
