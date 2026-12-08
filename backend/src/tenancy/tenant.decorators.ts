import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { PermissionKey } from '../auth/permissions.catalog.js';
import type { AuthenticatedRequest } from '../auth/auth.decorators.js';

/** Header that names the organisation a request works in. */
export const ORGANISATION_HEADER = 'x-organisation-id';

export const TENANT_SCOPED_KEY = 'tenantScoped';
export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';

/** The organisation (and the caller's place in it) resolved by TenantGuard. */
export interface TenantRequestContext {
  userId: string;
  organisationId: string;
  membershipId: string;
  permissions: ReadonlySet<string>;
  /** True: every legal entity. False: only those in legalEntityIds. */
  allEntities: boolean;
  legalEntityIds: ReadonlySet<string>;
}

export type TenantRequest = AuthenticatedRequest & {
  tenant?: TenantRequestContext;
};

/**
 * The route works inside one organisation, named by the X-Organisation-Id header.
 * The caller must be an active member of it.
 */
export const TenantScoped = () => SetMetadata(TENANT_SCOPED_KEY, true);

/** The caller needs every listed permission in the current organisation. Implies @TenantScoped(). */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  applyDecorators(
    SetMetadata(TENANT_SCOPED_KEY, true),
    SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions),
  );

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantRequestContext => {
    const request = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!request.tenant) {
      throw new Error('CurrentTenant used on a route without @TenantScoped()');
    }
    return request.tenant;
  },
);

/** May this member work with the given legal entity? */
export function canAccessEntity(
  tenant: TenantRequestContext,
  legalEntityId: string,
): boolean {
  return tenant.allEntities || tenant.legalEntityIds.has(legalEntityId);
}
