import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

export interface AccessTokenPayload {
  /** User id. */
  sub: string;
  /** Session id: lets the API reject tokens from a signed-out session. */
  sid: string;
}

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  signAccessToken(payload: AccessTokenPayload): Promise<string> {
    return this.jwt.signAsync({ ...payload });
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const decoded =
      await this.jwt.verifyAsync<Partial<AccessTokenPayload>>(token);
    if (typeof decoded.sub !== 'string' || typeof decoded.sid !== 'string') {
      throw new Error('Malformed access token');
    }
    return { sub: decoded.sub, sid: decoded.sid };
  }

  get accessTokenTtlSeconds(): number {
    return env.JWT_ACCESS_TTL_SECONDS;
  }

  /** 256-bit random refresh token. Only its hash is stored. */
  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  refreshExpiry(from = new Date()): Date {
    return new Date(
      from.getTime() + env.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
  }
}
