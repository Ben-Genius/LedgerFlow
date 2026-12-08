/**
 * Test-only database helpers. These connect as the OWNER role (DIRECT_URL), which bypasses
 * RLS, to set up fixtures, check results and clean up. The API under test still uses the
 * restricted role from DATABASE_URL.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';

export function ownerUrl(): string {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error('DIRECT_URL must be set for end-to-end tests');
  return url;
}

export function appUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL must be set for end-to-end tests');
  return url;
}

export function ownerPrisma(): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: ownerUrl() }),
  });
}

/**
 * Deletes every user whose email ends with `suffix`, every organisation they belong to and
 * everything in it, including posted journals and audit history. Runs in the owner's
 * maintenance mode, which lifts the immutability rules for this one transaction.
 */
export async function deleteTestData(
  db: PrismaClient,
  suffix: string,
): Promise<void> {
  const users = await db.user.findMany({
    where: { email: { endsWith: suffix } },
    select: { id: true, memberships: { select: { organisationId: true } } },
  });
  const userIds = users.map((u) => u.id);
  const orgIds = [
    ...new Set(
      users.flatMap((u) => u.memberships.map((m) => m.organisationId)),
    ),
  ];
  await deleteOrganisations(db, orgIds, userIds);
}

export async function deleteOrganisations(
  db: PrismaClient,
  orgIds: string[],
  userIds: string[] = [],
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ledgerflow.maintenance = 'on'`;
    const inOrg = { organisationId: { in: orgIds } };
    // Payments, invoices and transactions point at journals, so they go first.
    await tx.invoicePayment.deleteMany({ where: inOrg });
    await tx.invoice.deleteMany({ where: inOrg });
    await tx.transaction.deleteMany({ where: inOrg });
    // Reversals point at their originals, so they go first.
    await tx.journalEntry.deleteMany({
      where: { ...inOrg, reversalOfId: { not: null } },
    });
    await tx.journalEntry.deleteMany({ where: inOrg });
    await tx.accountingPeriod.deleteMany({ where: inOrg });
    await tx.financialAccount.deleteMany({ where: inOrg });
    await tx.project.deleteMany({ where: inOrg });
    await tx.contact.deleteMany({ where: inOrg });
    await tx.invitation.deleteMany({ where: inOrg });
    await tx.membership.deleteMany({
      where: { OR: [inOrg, { userId: { in: userIds } }] },
    });
    await tx.role.deleteMany({ where: inOrg });
    for (let level = 0; level < 50; level++) {
      const { count } = await tx.ledgerAccount.deleteMany({
        where: { ...inOrg, children: { none: {} } },
      });
      if (count === 0) break;
    }
    await tx.legalEntity.deleteMany({ where: inOrg });
    await tx.organisation.deleteMany({ where: { id: { in: orgIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.auditLog.deleteMany({ where: inOrg });
  });
}
