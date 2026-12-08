import { BadRequestException } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service.js';

/**
 * Checks that every tagged project belongs to the company and is still active. The database
 * re-checks at posting time (app.guard_journal_projects).
 */
export async function requireActiveProjects(
  tx: Tx,
  legalEntityId: string,
  projectIds: (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(projectIds.filter((p): p is string => Boolean(p)))];
  if (ids.length === 0) return;
  const found = await tx.project.findMany({
    where: { id: { in: ids }, legalEntityId },
    select: { code: true, status: true },
  });
  if (found.length !== ids.length) {
    throw new BadRequestException('Project not found in this company');
  }
  const done = found.find((p) => p.status !== 'ACTIVE');
  if (done) {
    throw new BadRequestException(
      `Project ${done.code} is completed and takes no new postings`,
    );
  }
}
