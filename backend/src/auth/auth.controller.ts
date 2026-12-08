import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { env } from '../config/env.js';
import { type AuthContext, CurrentAuth, Public } from './auth.decorators.js';
import {
  type AcceptInvitationInput,
  acceptInvitationSchema,
  type InvitationPreviewInput,
  invitationPreviewSchema,
  type LoginInput,
  loginSchema,
  type RegisterInput,
  registerSchema,
} from './auth.schemas.js';
import { AuthService, ClientInfo, IssuedTokens } from './auth.service.js';

export const REFRESH_COOKIE = 'lf_refresh';

/** Stricter limit for endpoints that check passwords or create accounts. */
const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };

function refreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    // The browser's view of the path: /api/auth behind the Vercel proxy, /auth when direct.
    path: `${env.PUBLIC_PATH_PREFIX}/auth`,
  };
}

function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.get('user-agent'), ipAddress: req.ip };
}

function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('register')
  async register(
    @Body({ schema: registerSchema }) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.register(body, clientInfo(req));
    this.setRefreshCookie(res, result.tokens);
    return {
      ...this.publicTokens(result.tokens),
      userId: result.userId,
      organisation: result.onboarding.organisation,
      legalEntity: result.onboarding.legalEntity,
    };
  }

  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.auth.login(body, clientInfo(req));
    this.setRefreshCookie(res, tokens);
    return this.publicTokens(tokens);
  }

  /** The token travels in the body, never the URL, so it stays out of access logs. */
  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('invitations/preview')
  @HttpCode(HttpStatus.OK)
  previewInvitation(@Body({ schema: invitationPreviewSchema }) body: InvitationPreviewInput) {
    return this.auth.previewInvitation(body.token);
  }

  @Public()
  @Throttle(CREDENTIAL_LIMIT)
  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(
    @Body({ schema: acceptInvitationSchema }) body: AcceptInvitationInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.acceptInvitation(body, clientInfo(req));
    this.setRefreshCookie(res, result.tokens);
    return { ...this.publicTokens(result.tokens), organisationId: result.organisationId };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const tokens = await this.auth.refresh(
        readRefreshCookie(req),
        clientInfo(req),
      );
      this.setRefreshCookie(res, tokens);
      return this.publicTokens(tokens);
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  }

  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.me(auth.userId);
  }

  private setRefreshCookie(res: Response, tokens: IssuedTokens): void {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...refreshCookieOptions(),
      expires: tokens.refreshExpiresAt,
    });
  }

  private publicTokens(tokens: IssuedTokens) {
    return {
      accessToken: tokens.accessToken,
      tokenType: 'Bearer' as const,
      expiresIn: tokens.expiresIn,
    };
  }
}
