import { NotFoundException } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service.js';
import {
  canAccessEntity,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';

/** 404 unless the caller may work with this company. */
export function assertEntityAccess(
  tenant: TenantRequestContext,
  legalEntityId: string,
): void {
  if (!canAccessEntity(tenant, legalEntityId)) {
    throw new NotFoundException('Company not found');
  }
}

/** Loads the company inside the current organisation (RLS) or throws 404. */
export async function requireEntity(tx: Tx, legalEntityId: string) {
  const entity = await tx.legalEntity.findUnique({
    where: { id: legalEntityId },
    select: { id: true, baseCurrency: true, status: true },
  });
  if (!entity) throw new NotFoundException('Company not found');
  return entity;
}
