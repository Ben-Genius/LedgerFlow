import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  OnboardingResult,
  OnboardingService,
} from '../organisations/onboarding.service.js';
import { ruleErrorToHttp } from '../common/db-errors.js';
import { hashInvitationToken } from '../team/team.service.js';
import type { AcceptInvitationInput, LoginInput, RegisterInput } from './auth.schemas.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

export interface ClientInfo {
  userAgent?: string;
  ipAddress?: string;
}

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  /** Goes into the httpOnly cookie, never into a response body. */
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface RegisterResult {
  tokens: IssuedTokens;
  userId: string;
  onboarding: OnboardingResult;
}

const INVALID_CREDENTIALS = 'Invalid email or password';

const INVITATION_STATE_MESSAGES: Record<string, string> = {
  revoked: 'This invitation was cancelled. Ask for a new link.',
  accepted: 'This invitation has already been used. Sign in instead.',
  expired: 'This invitation has expired. Ask for a new link.',
};

interface InvitationPreviewRow {
  organisation_name: string;
  email: string;
  full_name: string | null;
  role_name: string;
  invited_by_name: string | null;
  expires_at: Date;
  state: 'open' | 'revoked' | 'accepted' | 'expired';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly onboarding: OnboardingService,
  ) {}

  /** Creates the user, their organisation and first company, then signs them in. */
  async register(
    input: RegisterInput,
    client: ClientInfo,
  ): Promise<RegisterResult> {
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) throw this.emailTaken();

    const passwordHash = await this.passwords.hash(input.password);

    // IDs are generated here so the RLS context can name them before the rows exist.
    const userId = randomUUID();
    const organisationId = randomUUID();

    let result: { userId: string; onboarding: OnboardingResult };
    try {
      result = await this.prisma.withContext(
        { userId, organisationId },
        async (tx) => {
          await tx.user.create({
            data: {
              id: userId,
              email: input.email,
              fullName: input.fullName,
              passwordHash,
              lastLoginAt: new Date(),
            },
          });
          const onboarding = await this.onboarding.createOrganisation(tx, {
            organisationId,
            ownerUserId: userId,
            organisationName: input.organisationName,
            companyName: input.companyName,
          });
          return { userId, onboarding };
        },
      );
    } catch (error) {
      // Two sign-ups with the same email at the same moment.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (await this.prisma.user.count({ where: { email: input.email } })) > 0
      ) {
        throw this.emailTaken();
      }
      throw error;
    }

    const tokens = await this.startSession(result.userId, client);
    this.logger.log(
      `Registered organisation ${result.onboarding.organisation.id}`,
    );
    return { tokens, ...result };
  }

  async login(input: LoginInput, client: ClientInfo): Promise<IssuedTokens> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, passwordHash: true, status: true },
    });

    const valid = user?.passwordHash
      ? await this.passwords.verify(user.passwordHash, input.password)
      : await this.passwords.verifyAgainstDummy(input.password);

    if (!user || !valid || user.status !== 'ACTIVE') {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    return this.startSession(user.id, client);
  }

  /**
   * Swaps a refresh token for a new pair (rotation). Presenting a token that was already
   * swapped means it was copied: every session of that user is then signed out.
   */
  async refresh(
    refreshToken: string | undefined,
    client: ClientInfo,
  ): Promise<IssuedTokens> {
    if (!refreshToken) throw new UnauthorizedException('Not signed in');

    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: this.tokens.hashRefreshToken(refreshToken) },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { status: true } },
      },
    });
    if (!session) throw new UnauthorizedException('Not signed in');

    if (session.revokedAt) {
      await this.revokeAllSessions(session.userId);
      this.logger.warn(
        `Refresh token reuse for user ${session.userId}; all sessions revoked`,
      );
      throw new UnauthorizedException('Session expired. Sign in again.');
    }
    if (session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Session expired. Sign in again.');
    }

    // Only one request can win the swap, even if two arrive together.
    const { count } = await this.prisma.userSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count !== 1) {
      throw new UnauthorizedException('Session expired. Sign in again.');
    }

    return this.startSession(session.userId, client);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.userSession.updateMany({
      where: {
        refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * What an invite link offers, for the page shown before accepting. Only the holder of the
   * link can call this, so saying whether the email already has an account is safe here.
   */
  async previewInvitation(token: string) {
    const invite = await this.findInvitation(token);
    const account = await this.prisma.user.findUnique({
      where: { email: invite.email },
      select: { id: true },
    });
    return {
      organisationName: invite.organisation_name,
      email: invite.email,
      fullName: invite.full_name,
      roleName: invite.role_name,
      invitedBy: invite.invited_by_name,
      expiresAt: invite.expires_at,
      state: invite.state,
      accountExists: account !== null,
    };
  }

  /**
   * Accepts an invite link and signs the person in. An existing account confirms with its
   * password; a new email creates the account in the same transaction as the membership, so a
   * failed acceptance leaves no half-made user behind.
   */
  async acceptInvitation(
    input: AcceptInvitationInput,
    client: ClientInfo,
  ): Promise<{ tokens: IssuedTokens; organisationId: string }> {
    const invite = await this.findInvitation(input.token);
    if (invite.state !== 'open') {
      throw new BadRequestException(INVITATION_STATE_MESSAGES[invite.state]);
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: invite.email },
      select: { id: true, passwordHash: true, status: true },
    });

    let userId: string;
    let newUser: { passwordHash: string; fullName: string } | null = null;
    if (existing) {
      const valid = existing.passwordHash
        ? await this.passwords.verify(existing.passwordHash, input.password)
        : await this.passwords.verifyAgainstDummy(input.password);
      if (!valid || existing.status !== 'ACTIVE') {
        throw new UnauthorizedException(`Incorrect password for ${invite.email}`);
      }
      userId = existing.id;
    } else {
      if (input.password.length < 10) {
        throw new BadRequestException('Password must be at least 10 characters');
      }
      const fullName = input.fullName ?? invite.full_name;
      if (!fullName || fullName.trim().length < 2) {
        throw new BadRequestException('Enter your full name');
      }
      userId = randomUUID();
      newUser = { passwordHash: await this.passwords.hash(input.password), fullName: fullName.trim() };
    }

    let organisationId: string;
    try {
      organisationId = await this.prisma.withContext({ userId }, async (tx) => {
        if (newUser) {
          await tx.user.create({
            data: {
              id: userId,
              email: invite.email,
              fullName: newUser.fullName,
              passwordHash: newUser.passwordHash,
              // Opening the link proves the person controls this inbox or chat.
              emailVerifiedAt: new Date(),
            },
          });
        }
        const [row] = await tx.$queryRaw<{ organisation_id: string }[]>`
          SELECT app.accept_invitation(${hashInvitationToken(input.token)})::text AS organisation_id
        `;
        return row.organisation_id;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw this.emailTaken();
      }
      throw ruleErrorToHttp(error);
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
    const tokens = await this.startSession(userId, client);
    this.logger.log(`User ${userId} joined organisation ${organisationId} by invitation`);
    return { tokens, organisationId };
  }

  private async findInvitation(token: string): Promise<InvitationPreviewRow> {
    const rows = await this.prisma.$queryRaw<InvitationPreviewRow[]>`
      SELECT * FROM app.invitation_preview(${hashInvitationToken(token)})
    `;
    const invite = rows[0];
    if (!invite) throw new NotFoundException('This invitation link is not valid');
    return invite;
  }

  /** The signed-in user and every organisation and company they can open. */
  async me(userId: string) {
    // User-level context (no organisation): RLS shows every organisation they belong to.
    const user = await this.prisma.withContext({ userId }, (tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          fullName: true,
          emailVerifiedAt: true,
          mfaEnabled: true,
          memberships: {
            where: { status: 'ACTIVE', organisation: { status: 'ACTIVE' } },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              allEntities: true,
              organisation: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  countryCode: true,
                  baseCurrency: true,
                  legalEntities: {
                    where: { status: 'ACTIVE' },
                    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
                    select: {
                      id: true,
                      name: true,
                      baseCurrency: true,
                      isDefault: true,
                    },
                  },
                },
              },
              entityAccess: { select: { legalEntityId: true } },
              roles: {
                select: {
                  role: {
                    select: {
                      key: true,
                      name: true,
                      permissions: {
                        select: { permission: { select: { key: true } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        emailVerified: user.emailVerifiedAt !== null,
        mfaEnabled: user.mfaEnabled,
      },
      organisations: user.memberships.map((m) => {
        const allowed = new Set(m.entityAccess.map((a) => a.legalEntityId));
        const permissions = new Set(
          m.roles.flatMap((r) =>
            r.role.permissions.map((p) => p.permission.key),
          ),
        );
        return {
          id: m.organisation.id,
          name: m.organisation.name,
          slug: m.organisation.slug,
          countryCode: m.organisation.countryCode,
          baseCurrency: m.organisation.baseCurrency,
          membershipId: m.id,
          roles: m.roles.map((r) => ({ key: r.role.key, name: r.role.name })),
          permissions: [...permissions].sort(),
          legalEntities: m.organisation.legalEntities.filter(
            (e) => m.allEntities || allowed.has(e.id),
          ),
        };
      }),
    };
  }

  private async startSession(
    userId: string,
    client: ClientInfo,
  ): Promise<IssuedTokens> {
    const refreshToken = this.tokens.generateRefreshToken();
    const refreshExpiresAt = this.tokens.refreshExpiry();
    const session = await this.prisma.userSession.create({
      data: {
        userId,
        refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
        userAgent: client.userAgent?.slice(0, 500),
        ipAddress: client.ipAddress,
        expiresAt: refreshExpiresAt,
      },
      select: { id: true },
    });
    const accessToken = await this.tokens.signAccessToken({
      sub: userId,
      sid: session.id,
    });
    return {
      accessToken,
      expiresIn: this.tokens.accessTokenTtlSeconds,
      refreshToken,
      refreshExpiresAt,
    };
  }

  private async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private emailTaken(): ConflictException {
    return new ConflictException('An account with this email already exists');
  }
}
