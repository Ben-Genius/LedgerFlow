import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TenantRequestContext } from '../tenancy/tenant.decorators.js';

export const listAuditQuerySchema = z.object({
  legalEntityId: z.uuid().optional(),
  tableName: z.string().max(63).optional(),
  recordId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListAuditQuery = z.output<typeof listAuditQuerySchema>;

/**
 * Reads the audit history that database triggers write for every change to organisation
 * data. RLS limits it to the current organisation and the companies the caller can access.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenant: TenantRequestContext, query: ListAuditQuery) {
    return this.prisma.withContext(tenant, async (tx) => {
      const where = {
        legalEntityId: query.legalEntityId,
        tableName: query.tableName,
        recordId: query.recordId,
      };
      const [total, items] = await Promise.all([
        tx.auditLog.count({ where }),
        tx.auditLog.findMany({
          where,
          orderBy: { occurredAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return { page: query.page, pageSize: query.pageSize, total, items };
    });
  }
}
