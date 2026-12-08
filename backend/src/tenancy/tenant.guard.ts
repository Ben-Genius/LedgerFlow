import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ORGANISATION_HEADER,
  REQUIRED_PERMISSIONS_KEY,
  TENANT_SCOPED_KEY,
  TenantRequest,
} from './tenant.decorators.js';

const uuid = z.uuid();
const NO_ACCESS = 'You do not have access to this organisation';

/**
 * Runs after JwtAuthGuard on routes marked @TenantScoped() or @RequirePermissions().
 * Resolves the organisation from the X-Organisation-Id header, checks the caller is an active
 * member, loads their permissions and entity access, and enforces required permissions.
 *
 * The membership lookup itself runs under RLS, so a non-member gets nothing back even if this
 * code were wrong. An unknown organisation and one the caller does not belong to give the same
 * answer, so the header cannot be used to discover organisations.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const scoped = this.reflector.getAllAndOverride<boolean>(
      TENANT_SCOPED_KEY,
      targets,
    );
    if (!scoped) return true;

    const request = context.switchToHttp().getRequest<TenantRequest>();
    if (!request.auth) throw new ForbiddenException(NO_ACCESS);

    const header = request.get(ORGANISATION_HEADER);
    if (!header) {
      throw new BadRequestException(
        `Choose an organisation: send its id in the ${ORGANISATION_HEADER} header`,
      );
    }
    const parsed = uuid.safeParse(header);
    if (!parsed.success) throw new ForbiddenException(NO_ACCESS);
    const organisationId = parsed.data;
    const userId = request.auth.userId;

    const membership = await this.prisma.withContext(
      { userId, organisationId },
      (tx) =>
        tx.membership.findFirst({
          where: { organisationId, userId, status: 'ACTIVE' },
          select: {
            id: true,
            allEntities: true,
            entityAccess: { select: { legalEntityId: true } },
            roles: {
              select: {
                role: {
                  select: {
                    permissions: {
                      select: { permission: { select: { key: true } } },
                    },
                  },
                },
              },
            },
          },
        }),
    );
    if (!membership) throw new ForbiddenException(NO_ACCESS);

    const permissions = new Set(
      membership.roles.flatMap((r) =>
        r.role.permissions.map((p) => p.permission.key),
      ),
    );

    const required =
      this.reflector.getAllAndMerge<string[]>(
        REQUIRED_PERMISSIONS_KEY,
        targets,
      ) ?? [];
    const missing = required.filter((p) => !permissions.has(p));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `You need the ${missing.join(', ')} permission for this`,
      );
    }

    request.tenant = {
      userId,
      organisationId,
      membershipId: membership.id,
      permissions,
      allEntities: membership.allEntities,
      legalEntityIds: new Set(
        membership.entityAccess.map((a) => a.legalEntityId),
      ),
    };
    return true;
  }
}
