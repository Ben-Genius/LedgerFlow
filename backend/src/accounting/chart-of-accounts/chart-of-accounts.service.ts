import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ledgerflowRuleMessage } from '../../common/db-errors.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AccountType } from '../../generated/prisma/enums.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import type { TenantRequestContext } from '../../tenancy/tenant.decorators.js';
import { assertEntityAccess, requireEntity } from '../entity-scope.js';
import type {
  CreateAccountInput,
  ListAccountsQuery,
  UpdateAccountInput,
} from './chart-of-accounts.schemas.js';
import {
  defaultNormalBalance,
  GHANA_SME_TEMPLATE,
  type TemplateAccount,
} from './ghana-sme.template.js';

const SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  type: true,
  normalBalance: true,
  parentId: true,
  isPostable: true,
  currency: true,
  systemKey: true,
  isSystem: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** Names of the constraints the database trigger raises, for readable errors. */
const TREE_CONSTRAINTS = [
  'chart_of_accounts_parent_is_header',
  'chart_of_accounts_parent_same_type',
  'chart_of_accounts_no_cycles',
  'chart_of_accounts_header_has_children',
  'chart_of_accounts_not_own_parent_chk',
];

@Injectable()
export class ChartOfAccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates the default chart for a new legal entity, in one statement.
   * Runs inside the caller's transaction (registration or company creation).
   */
  async seedDefaultChart(
    tx: Tx,
    organisationId: string,
    legalEntityId: string,
    template: readonly TemplateAccount[] = GHANA_SME_TEMPLATE,
  ): Promise<number> {
    const idByCode = new Map(template.map((a) => [a.code, randomUUID()]));
    const { count } = await tx.ledgerAccount.createMany({
      data: template.map((a) => ({
        id: idByCode.get(a.code)!,
        organisationId,
        legalEntityId,
        code: a.code,
        name: a.name,
        description: a.description,
        type: a.type,
        normalBalance: a.normalBalance ?? defaultNormalBalance(a.type),
        parentId: a.parent ? idByCode.get(a.parent)! : null,
        isPostable: !a.header,
        systemKey: a.systemKey,
        isSystem: Boolean(a.systemKey),
      })),
    });
    return count;
  }

  list(
    tenant: TenantRequestContext,
    legalEntityId: string,
    query: ListAccountsQuery,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.prisma.withContext(tenant, async (tx) => {
      await requireEntity(tx, legalEntityId);
      return tx.ledgerAccount.findMany({
        where: {
          legalEntityId,
          ...(query.includeArchived ? {} : { status: 'ACTIVE' }),
        },
        orderBy: { code: 'asc' },
        select: SELECT,
      });
    });
  }

  async create(
    tenant: TenantRequestContext,
    legalEntityId: string,
    input: CreateAccountInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.mapErrors(() =>
      this.prisma.withContext(tenant, async (tx) => {
        await requireEntity(tx, legalEntityId);

        let type: AccountType | undefined = input.type;
        if (input.parentId) {
          const parent = await this.requireParent(
            tx,
            legalEntityId,
            input.parentId,
          );
          if (type && type !== parent.type) {
            throw new BadRequestException(
              `A sub-account must have the same type as its parent (${parent.type})`,
            );
          }
          type = parent.type;
        }
        if (!type) {
          throw new BadRequestException(
            'Choose a type for a top-level account',
          );
        }

        return tx.ledgerAccount.create({
          data: {
            organisationId: tenant.organisationId,
            legalEntityId,
            code: input.code,
            name: input.name,
            description: input.description,
            type,
            normalBalance: input.normalBalance ?? defaultNormalBalance(type),
            parentId: input.parentId ?? null,
            isPostable: !input.isHeader,
            currency: input.currency,
          },
          select: SELECT,
        });
      }),
    );
  }

  async update(
    tenant: TenantRequestContext,
    legalEntityId: string,
    accountId: string,
    input: UpdateAccountInput,
  ) {
    assertEntityAccess(tenant, legalEntityId);
    return this.mapErrors(() =>
      this.prisma.withContext(tenant, async (tx) => {
        const account = await tx.ledgerAccount.findFirst({
          where: { id: accountId, legalEntityId },
          select: {
            id: true,
            type: true,
            isSystem: true,
            isPostable: true,
            _count: { select: { children: { where: { status: 'ACTIVE' } } } },
          },
        });
        if (!account) throw new NotFoundException('Account not found');

        if (account.isSystem) {
          if (input.status === 'ARCHIVED') {
            throw new BadRequestException(
              'This account is used by LedgerFlow and cannot be archived',
            );
          }
          if (
            input.isHeader !== undefined &&
            input.isHeader === account.isPostable
          ) {
            throw new BadRequestException(
              'This account is used by LedgerFlow; it cannot switch between header and postable',
            );
          }
        }
        if (input.status === 'ARCHIVED' && account._count.children > 0) {
          throw new BadRequestException(
            'Archive or move its sub-accounts first',
          );
        }
        if (input.isHeader === false && account._count.children > 0) {
          throw new BadRequestException(
            'This account has sub-accounts, so it must stay a header',
          );
        }
        if (input.parentId) {
          if (input.parentId === accountId) {
            throw new BadRequestException(
              'An account cannot be its own parent',
            );
          }
          const parent = await this.requireParent(
            tx,
            legalEntityId,
            input.parentId,
          );
          if (parent.type !== account.type) {
            throw new BadRequestException(
              `A sub-account must have the same type as its parent (${parent.type})`,
            );
          }
          // The database trigger also rejects cycles; checking here gives a clearer error.
          if (await this.isDescendant(tx, input.parentId, accountId)) {
            throw new BadRequestException(
              'An account cannot be placed under one of its own sub-accounts',
            );
          }
        }

        return tx.ledgerAccount.update({
          where: { id: accountId },
          data: {
            code: input.code,
            name: input.name,
            description: input.description,
            parentId: input.parentId,
            isPostable:
              input.isHeader === undefined ? undefined : !input.isHeader,
            normalBalance: input.normalBalance,
            status: input.status,
          },
          select: SELECT,
        });
      }),
    );
  }

  /**
   * Deletes an account only if nothing has ever referred to it: no journal lines (draft or
   * posted), transactions, invoice lines, bank/cash account or sub-accounts. A used account
   * keeps the audit trail intact and is archived instead.
   */
  async remove(tenant: TenantRequestContext, legalEntityId: string, accountId: string) {
    assertEntityAccess(tenant, legalEntityId);
    return this.mapErrors(() =>
      this.prisma.withContext(tenant, async (tx) => {
        const account = await tx.ledgerAccount.findFirst({
          where: { id: accountId, legalEntityId },
          select: {
            isSystem: true,
            financialAccount: { select: { id: true } },
            _count: {
              select: {
                children: true,
                journalLines: true,
                invoiceLines: true,
                transactionCategories: true,
              },
            },
          },
        });
        if (!account) throw new NotFoundException('Account not found');
        if (account.isSystem) {
          throw new BadRequestException(
            'This account is used by LedgerFlow and cannot be deleted',
          );
        }
        if (account._count.children > 0) {
          throw new BadRequestException('Delete or move its sub-accounts first');
        }
        const { journalLines, invoiceLines, transactionCategories } = account._count;
        if (account.financialAccount || journalLines + invoiceLines + transactionCategories > 0) {
          throw new BadRequestException(
            'This account has been used, so it cannot be deleted; archive it instead',
          );
        }
        await tx.ledgerAccount.delete({ where: { id: accountId } });
      }),
    );
  }

  private async requireParent(tx: Tx, legalEntityId: string, parentId: string) {
    const parent = await tx.ledgerAccount.findFirst({
      where: { id: parentId, legalEntityId },
      select: { type: true, isPostable: true, status: true },
    });
    if (!parent) {
      throw new BadRequestException('Parent account not found in this company');
    }
    if (parent.isPostable) {
      throw new BadRequestException(
        'The parent must be a header account, not one you post to',
      );
    }
    if (parent.status !== 'ACTIVE') {
      throw new BadRequestException('The parent account is archived');
    }
    return parent;
  }

  /** Is `candidateId` inside the subtree of `ancestorId`? */
  private async isDescendant(
    tx: Tx,
    candidateId: string,
    ancestorId: string,
  ): Promise<boolean> {
    let current: string | null = candidateId;
    for (let depth = 0; current && depth < 50; depth++) {
      if (current === ancestorId) return true;
      const row: { parentId: string | null } | null =
        await tx.ledgerAccount.findUnique({
          where: { id: current },
          select: { parentId: true },
        });
      current = row?.parentId ?? null;
    }
    return false;
  }

  private async mapErrors<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An account with this code already exists in this company',
        );
      }
      // Database rules about accounts with postings (balance, type, header).
      const rule = ledgerflowRuleMessage(error);
      if (rule) {
        throw new BadRequestException(
          rule.charAt(0).toUpperCase() + rule.slice(1),
        );
      }
      // Backstop: the database trigger caught a tree rule the checks above missed.
      const message = error instanceof Error ? error.message : '';
      if (TREE_CONSTRAINTS.some((c) => message.includes(c))) {
        throw new BadRequestException(
          'That change would break the account tree',
        );
      }
      throw error;
    }
  }
}
