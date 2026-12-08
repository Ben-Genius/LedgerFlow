import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { assertEntityAccess, requireEntity } from '../accounting/entity-scope.js';
import { JournalsService } from '../accounting/journals/journals.service.js';
import { formatIsoDate, parseIsoDate } from '../common/dates.js';
import { requireActiveProjects } from '../projects/project-scope.js';
import { ruleErrorToHttp } from '../common/db-errors.js';
import { Decimal } from '../common/money.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';
import type {
  CreateInvoiceInput,
  InvoiceLineInput,
  ListInvoicesQuery,
  RecordPaymentInput,
  UpdateInvoiceInput,
  VoidInvoiceInput,
} from './invoicing.schemas.js';

export type Direction = 'SALES' | 'PURCHASE';

/** The control account each direction posts to, found by systemKey. */
const CONTROL_KEY = {
  SALES: 'accounts_receivable',
  PURCHASE: 'accounts_payable',
} as const;
const NOUN = { SALES: 'Invoice', PURCHASE: 'Bill' } as const;

const DAY_MS = 86_400_000;

const SUMMARY_SELECT = {
  id: true,
  direction: true,
  number: true,
  reference: true,
  status: true,
  issueDate: true,
  dueDate: true,
  currency: true,
  total: true,
  contact: { select: { id: true, name: true } },
  createdAt: true,
} satisfies Prisma.InvoiceSelect;

const DETAIL_SELECT = {
  ...SUMMARY_SELECT,
  notes: true,
  journalEntry: {
    select: { id: true, number: true, reversedBy: { select: { id: true, number: true } } },
  },
  lines: {
    orderBy: { lineNumber: 'asc' },
    select: {
      id: true,
      lineNumber: true,
      description: true,
      accountId: true,
      account: { select: { code: true, name: true } },
      quantity: true,
      unitPrice: true,
      amount: true,
      projectId: true,
    },
  },
  payments: {
    orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      paymentDate: true,
      amount: true,
      reference: true,
      status: true,
      financialAccount: { select: { id: true, name: true } },
      journalEntry: { select: { id: true, number: true } },
      voidedAt: true,
    },
  },
  createdByUserId: true,
  issuedByUserId: true,
  issuedAt: true,
  voidedByUserId: true,
  voidedAt: true,
  voidReason: true,
  updatedAt: true,
} satisfies Prisma.InvoiceSelect;

type Summary = Prisma.InvoiceGetPayload<{ select: typeof SUMMARY_SELECT }>;
type Detail = Prisma.InvoiceGetPayload<{ select: typeof DETAIL_SELECT }>;

/** quantity × unit price, rounded half-up to 2 places (the database checks the same rule). */
export function lineAmount(quantity: string, unitPrice: string): Decimal {
  return new Decimal(quantity)
    .times(unitPrice)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function today(): Date {
  return parseIsoDate(formatIsoDate(new Date()));
}

function presentSummary(i: Summary, paid: Decimal) {
  const balanceDue = i.status === 'ISSUED' ? i.total.minus(paid) : new Decimal(0);
  const overdueDays =
    i.status === 'ISSUED'
      ? Math.max(0, Math.round((today().getTime() - i.dueDate.getTime()) / DAY_MS))
      : 0;
  return {
    id: i.id,
    number: i.number,
    reference: i.reference,
    status: i.status,
    contact: i.contact,
    issueDate: formatIsoDate(i.issueDate),
    dueDate: formatIsoDate(i.dueDate),
    currency: i.currency,
    total: i.total.toFixed(2),
    amountPaid: paid.toFixed(2),
    balanceDue: balanceDue.toFixed(2),
    overdueDays,
    createdAt: i.createdAt,
  };
}

function presentDetail(i: Detail) {
  const paid = i.payments
    .filter((p) => p.status === 'POSTED')
    .reduce((t, p) => t.plus(p.amount), new Decimal(0));
  return {
    ...presentSummary(i, paid),
    notes: i.notes,
    journal: i.journalEntry ? { id: i.journalEntry.id, number: i.journalEntry.number } : null,
    voidJournal: i.journalEntry?.reversedBy ?? null,
    lines: i.lines.map((l) => ({
      id: l.id,
      lineNumber: l.lineNumber,
      description: l.description,
      accountId: l.accountId,
      accountCode: l.account.code,
      accountName: l.account.name,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toFixed(2),
      amount: l.amount.toFixed(2),
      projectId: l.projectId,
    })),
    payments: i.payments.map((p) => ({
      id: p.id,
      paymentDate: formatIsoDate(p.paymentDate),
      amount: p.amount.toFixed(2),
      reference: p.reference,
      status: p.status,
      financialAccount: p.financialAccount,
      journal: p.journalEntry,
      voidedAt: p.voidedAt,
    })),
    createdByUserId: i.createdByUserId,
    issuedByUserId: i.issuedByUserId,
    issuedAt: i.issuedAt,
    voidedByUserId: i.voidedByUserId,
    voidedAt: i.voidedAt,
    voidReason: i.voidReason,
    updatedAt: i.updatedAt,
  };
}

/**
 * Sales invoices and supplier bills share one engine; `direction` decides which side of the
 * ledger they post to. Issuing posts the invoice to receivables (or payables); each payment
 * posts against a bank, MoMo or cash account. Issued invoices are corrected by voiding.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journals: JournalsService,
  ) {}

  list(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    query: ListInvoicesQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      const where: Prisma.InvoiceWhereInput = {
        legalEntityId,
        direction,
        contactId: query.contactId,
        ...(query.overdue
          ? { status: 'ISSUED', dueDate: { lt: today() } }
          : { status: query.status }),
        issueDate: {
          gte: query.from ? parseIsoDate(query.from) : undefined,
          lte: query.to ? parseIsoDate(query.to) : undefined,
        },
      };
      const [total, rows] = await Promise.all([
        tx.invoice.count({ where }),
        tx.invoice.findMany({
          where,
          orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: SUMMARY_SELECT,
        }),
      ]);
      const sums = await tx.invoicePayment.groupBy({
        by: ['invoiceId'],
        where: { invoiceId: { in: rows.map((r) => r.id) }, status: 'POSTED' },
        _sum: { amount: true },
      });
      const paid = new Map(sums.map((s) => [s.invoiceId, new Decimal(s._sum.amount ?? 0)]));
      return {
        items: rows.map((r) => presentSummary(r, paid.get(r.id) ?? new Decimal(0))),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    });
  }

  get(tenant: TenantRequestContext, legalEntityId: string, direction: Direction, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) =>
      presentDetail(await this.load(tx, legalEntityId, direction, id)),
    );
  }

  create(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    input: CreateInvoiceInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    const issuePermission = direction === 'SALES' ? 'receivables.issue' : 'payables.issue';
    if (input.issue && !tenant.permissions.has(issuePermission)) {
      throw new ForbiddenException('You may prepare drafts but not issue them; save it as a draft');
    }
    return this.run(tenant, async (tx) => {
      const entity = await requireEntity(tx, legalEntityId);
      const contact = await this.requireContact(tx, legalEntityId, direction, input.contactId);
      await this.validateLineAccounts(tx, legalEntityId, input.lines);
      const issueDate = parseIsoDate(input.issueDate);
      const invoice = await tx.invoice.create({
        data: {
          organisationId: tenant.organisationId,
          legalEntityId,
          direction,
          contactId: contact.id,
          issueDate,
          dueDate: input.dueDate
            ? parseIsoDate(input.dueDate)
            : new Date(issueDate.getTime() + contact.paymentTermsDays * DAY_MS),
          reference: input.reference,
          notes: input.notes,
          currency: entity.baseCurrency,
          total: this.total(input.lines),
          createdByUserId: tenant.userId,
        },
        select: { id: true },
      });
      await tx.invoiceLine.createMany({
        data: this.lineData(tenant, legalEntityId, invoice.id, input.lines),
      });
      if (input.issue) await this.issueWithin(tx, tenant, legalEntityId, direction, invoice.id);
      return presentDetail(await this.load(tx, legalEntityId, direction, invoice.id));
    });
  }

  updateDraft(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    id: string,
    input: UpdateInvoiceInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const current = await this.requireDraft(tx, legalEntityId, direction, id);
      if (input.contactId) {
        await this.requireContact(tx, legalEntityId, direction, input.contactId);
      }
      const issueDate = input.issueDate ? parseIsoDate(input.issueDate) : current.issueDate;
      const dueDate = input.dueDate ? parseIsoDate(input.dueDate) : current.dueDate;
      if (dueDate < issueDate) {
        throw new BadRequestException('The due date cannot be before the issue date');
      }
      if (input.lines) {
        await this.validateLineAccounts(tx, legalEntityId, input.lines);
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceLine.createMany({
          data: this.lineData(tenant, legalEntityId, id, input.lines),
        });
      }
      await tx.invoice.update({
        where: { id },
        data: {
          contactId: input.contactId,
          issueDate,
          dueDate,
          reference: input.reference,
          notes: input.notes,
          ...(input.lines && { total: this.total(input.lines) }),
        },
      });
      return presentDetail(await this.load(tx, legalEntityId, direction, id));
    });
  }

  deleteDraft(tenant: TenantRequestContext, legalEntityId: string, direction: Direction, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.requireDraft(tx, legalEntityId, direction, id);
      await tx.invoice.delete({ where: { id } });
    });
  }

  issue(tenant: TenantRequestContext, legalEntityId: string, direction: Direction, id: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      await this.issueWithin(tx, tenant, legalEntityId, direction, id);
      return presentDetail(await this.load(tx, legalEntityId, direction, id));
    });
  }

  void(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    id: string,
    input: VoidInvoiceInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const invoice = await this.load(tx, legalEntityId, direction, id);
      if (invoice.status === 'DRAFT') {
        throw new BadRequestException('Drafts are not voided; delete the draft instead');
      }
      if (invoice.status === 'VOIDED') {
        throw new ConflictException(`This ${NOUN[direction].toLowerCase()} is already voided`);
      }
      if (invoice.payments.some((p) => p.status === 'POSTED')) {
        throw new BadRequestException('Void the payments on it first');
      }
      await this.journals.reverseWithin(tx, tenant, legalEntityId, invoice.journalEntry!.id, {
        entryDate: input.date,
        description: `Void ${invoice.number}: ${input.reason}`.slice(0, 500),
      });
      await tx.invoice.update({
        where: { id },
        data: {
          status: 'VOIDED',
          voidedAt: new Date(),
          voidedByUserId: tenant.userId,
          voidReason: input.reason,
        },
      });
      return presentDetail(await this.load(tx, legalEntityId, direction, id));
    });
  }

  recordPayment(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    id: string,
    input: RecordPaymentInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const invoice = await this.load(tx, legalEntityId, direction, id);
      if (invoice.status !== 'ISSUED') {
        throw new BadRequestException(
          invoice.status === 'PAID'
            ? `This ${NOUN[direction].toLowerCase()} is already paid in full`
            : `Payments go against issued ${NOUN[direction].toLowerCase()}s only`,
        );
      }
      const account = await tx.financialAccount.findFirst({
        where: { id: input.financialAccountId, legalEntityId },
        select: { ledgerAccountId: true, status: true },
      });
      if (!account) throw new BadRequestException('Account not found in this company');
      if (account.status !== 'ACTIVE') {
        throw new BadRequestException('Archived accounts cannot take new payments');
      }

      // The database also checks this, under a lock, against payments made at the same time.
      const amount = new Decimal(input.amount);
      const paid = invoice.payments
        .filter((p) => p.status === 'POSTED')
        .reduce((t, p) => t.plus(p.amount), new Decimal(0));
      const owed = invoice.total.minus(paid);
      if (amount.gt(owed)) {
        throw new BadRequestException(
          `The payment (${amount.toFixed(2)}) is more than the ${owed.toFixed(2)} still owed`,
        );
      }

      const control = await this.controlAccount(tx, legalEntityId, direction);
      const paymentId = randomUUID();
      const journalId = await this.journals.postSystemJournal(tx, tenant, legalEntityId, {
        entryDate: parseIsoDate(input.paymentDate),
        description: `${direction === 'SALES' ? 'Payment from' : 'Payment to'} ${invoice.contact.name} for ${invoice.number}`,
        reference: input.reference,
        source: 'INVOICE_PAYMENT',
        sourceId: paymentId,
        currency: invoice.currency,
        lines:
          direction === 'SALES'
            ? [
                { accountId: account.ledgerAccountId, debit: amount },
                { accountId: control, credit: amount },
              ]
            : [
                { accountId: control, debit: amount },
                { accountId: account.ledgerAccountId, credit: amount },
              ],
      });
      await tx.invoicePayment.create({
        data: {
          id: paymentId,
          organisationId: tenant.organisationId,
          legalEntityId,
          invoiceId: id,
          financialAccountId: input.financialAccountId,
          paymentDate: parseIsoDate(input.paymentDate),
          amount,
          reference: input.reference,
          journalEntryId: journalId,
          createdByUserId: tenant.userId,
        },
      });
      if (amount.eq(owed)) {
        await tx.invoice.update({ where: { id }, data: { status: 'PAID' } });
      }
      return presentDetail(await this.load(tx, legalEntityId, direction, id));
    });
  }

  voidPayment(
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    id: string,
    paymentId: string,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.run(tenant, async (tx) => {
      const invoice = await this.load(tx, legalEntityId, direction, id);
      const payment = invoice.payments.find((p) => p.id === paymentId);
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status === 'VOIDED') {
        throw new ConflictException('This payment is already voided');
      }
      await this.journals.reverseWithin(tx, tenant, legalEntityId, payment.journalEntry.id, {
        entryDate: payment.paymentDate.toISOString().slice(0, 10),
        description: `Void payment for ${invoice.number}`,
      });
      await tx.invoicePayment.update({
        where: { id: paymentId },
        data: { status: 'VOIDED', voidedAt: new Date(), voidedByUserId: tenant.userId },
      });
      if (invoice.status === 'PAID') {
        await tx.invoice.update({ where: { id }, data: { status: 'ISSUED' } });
      }
      return presentDetail(await this.load(tx, legalEntityId, direction, id));
    });
  }

  /** Posts the invoice journal (one line per invoice line plus the control account). */
  private async issueWithin(
    tx: Tx,
    tenant: TenantRequestContext,
    legalEntityId: string,
    direction: Direction,
    id: string,
  ): Promise<void> {
    const invoice = await this.load(tx, legalEntityId, direction, id);
    if (invoice.status !== 'DRAFT') {
      throw new ConflictException(`This ${NOUN[direction].toLowerCase()} is already issued`);
    }
    if (invoice.total.lte(0)) {
      throw new BadRequestException(`A ${NOUN[direction].toLowerCase()} must total more than zero`);
    }
    const control = await this.controlAccount(tx, legalEntityId, direction);
    const sales = direction === 'SALES';
    const journalId = await this.journals.postSystemJournal(tx, tenant, legalEntityId, {
      entryDate: invoice.issueDate,
      description: `${NOUN[direction]} ${sales ? 'to' : 'from'} ${invoice.contact.name}`,
      reference: invoice.reference,
      source: 'INVOICE',
      sourceId: id,
      currency: invoice.currency,
      lines: [
        { accountId: control, ...(sales ? { debit: invoice.total } : { credit: invoice.total }) },
        ...invoice.lines
          .filter((l) => l.amount.gt(0))
          .map((l) => ({
            accountId: l.accountId,
            description: l.description,
            projectId: l.projectId,
            ...(sales ? { credit: l.amount } : { debit: l.amount }),
          })),
      ],
    });
    await tx.invoice.update({
      where: { id },
      data: {
        status: 'ISSUED',
        journalEntryId: journalId,
        issuedAt: new Date(),
        issuedByUserId: tenant.userId,
      },
    });
  }

  private total(lines: InvoiceLineInput[]): Decimal {
    return lines.reduce((t, l) => t.plus(lineAmount(l.quantity, l.unitPrice)), new Decimal(0));
  }

  private lineData(
    tenant: TenantRequestContext,
    legalEntityId: string,
    invoiceId: string,
    lines: InvoiceLineInput[],
  ) {
    return lines.map((l, index) => ({
      organisationId: tenant.organisationId,
      legalEntityId,
      invoiceId,
      lineNumber: index + 1,
      description: l.description,
      accountId: l.accountId,
      quantity: new Decimal(l.quantity),
      unitPrice: new Decimal(l.unitPrice),
      amount: lineAmount(l.quantity, l.unitPrice),
      projectId: l.projectId,
    }));
  }

  private async controlAccount(tx: Tx, legalEntityId: string, direction: Direction) {
    const control = await tx.ledgerAccount.findFirst({
      where: { legalEntityId, systemKey: CONTROL_KEY[direction] },
      select: { id: true },
    });
    if (!control) {
      throw new BadRequestException(
        `The chart of accounts has no ${direction === 'SALES' ? 'receivables' : 'payables'} account`,
      );
    }
    return control.id;
  }

  private async requireContact(
    tx: Tx,
    legalEntityId: string,
    direction: Direction,
    contactId: string,
  ) {
    const contact = await tx.contact.findFirst({
      where: { id: contactId, legalEntityId },
      select: { id: true, isCustomer: true, isSupplier: true, isArchived: true, paymentTermsDays: true },
    });
    if (!contact) throw new BadRequestException('Contact not found in this company');
    if (direction === 'SALES' ? !contact.isCustomer : !contact.isSupplier) {
      throw new BadRequestException(
        direction === 'SALES' ? 'This contact is not a customer' : 'This contact is not a supplier',
      );
    }
    if (contact.isArchived) throw new BadRequestException('This contact is archived');
    return contact;
  }

  /**
   * Lines post to ordinary accounts: not headers, archived accounts, the receivables or
   * payables control accounts, or bank/MoMo/cash accounts (those move through payments).
   */
  private async validateLineAccounts(
    tx: Tx,
    legalEntityId: string,
    lines: InvoiceLineInput[],
  ): Promise<void> {
    const ids = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await tx.ledgerAccount.findMany({
      where: { id: { in: ids }, legalEntityId },
      select: {
        code: true,
        isPostable: true,
        status: true,
        systemKey: true,
        financialAccount: { select: { id: true } },
      },
    });
    if (accounts.length !== ids.length) {
      throw new BadRequestException('One or more accounts do not belong to this company');
    }
    await requireActiveProjects(
      tx,
      legalEntityId,
      lines.map((l) => l.projectId),
    );
    const bad = accounts.find(
      (a) =>
        !a.isPostable ||
        a.status !== 'ACTIVE' ||
        a.financialAccount ||
        a.systemKey === CONTROL_KEY.SALES ||
        a.systemKey === CONTROL_KEY.PURCHASE,
    );
    if (bad) {
      throw new BadRequestException(
        `Account ${bad.code} cannot be used on an invoice line: choose an active revenue, expense or asset account`,
      );
    }
  }

  private async requireDraft(tx: Tx, legalEntityId: string, direction: Direction, id: string) {
    const invoice = await tx.invoice.findFirst({
      where: { id, legalEntityId, direction },
      select: { status: true, issueDate: true, dueDate: true },
    });
    if (!invoice) throw new NotFoundException(`${NOUN[direction]} not found`);
    if (invoice.status !== 'DRAFT') {
      throw new ConflictException(
        `Issued ${NOUN[direction].toLowerCase()}s cannot be changed or deleted; void them instead`,
      );
    }
    return invoice;
  }

  private async load(tx: Tx, legalEntityId: string, direction: Direction, id: string) {
    const invoice = await tx.invoice.findFirst({
      where: { id, legalEntityId, direction },
      select: DETAIL_SELECT,
    });
    if (!invoice) throw new NotFoundException(`${NOUN[direction]} not found`);
    return invoice;
  }

  private async run<T>(tenant: TenantRequestContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.withContext(tenant, fn);
    } catch (error) {
      throw ruleErrorToHttp(error);
    }
  }
}
