import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { PERMISSIONS } from './permissions.catalog.js';

/** Makes sure every permission in the catalogue exists in the database. */
@Injectable()
export class PermissionsSyncService implements OnModuleInit {
  private readonly logger = new Logger(PermissionsSyncService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    const entries = Object.entries(PERMISSIONS).map(([key, description]) => ({
      key,
      module: key.split('.')[0],
      description,
    }));

    const existing = new Map(
      (await this.prisma.permission.findMany()).map((p) => [p.key, p]),
    );
    const missing = entries.filter((e) => !existing.has(e.key));
    const changed = entries.filter((e) => {
      const row = existing.get(e.key);
      return (
        row && (row.module !== e.module || row.description !== e.description)
      );
    });

    if (missing.length > 0) {
      await this.prisma.permission.createMany({
        data: missing,
        skipDuplicates: true,
      });
      this.logger.log(`Added ${missing.length} permission(s) to the catalogue`);
    }
    if (changed.length > 0) {
      await this.prisma.$transaction(
        changed.map((e) =>
          this.prisma.permission.update({
            where: { key: e.key },
            data: { module: e.module, description: e.description },
          }),
        ),
      );
    }
  }
}
