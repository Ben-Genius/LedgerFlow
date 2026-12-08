import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service.js';

describe('TokenService', () => {
  const jwt = new JwtService({
    secret: 'test-secret-that-is-at-least-32-characters',
    signOptions: { expiresIn: 60, algorithm: 'HS256' },
    verifyOptions: { algorithms: ['HS256'] },
  });
  const service = new TokenService(jwt);

  it('round-trips the user and session ids through an access token', async () => {
    const token = await service.signAccessToken({
      sub: 'user-1',
      sid: 'sess-1',
    });
    await expect(service.verifyAccessToken(token)).resolves.toEqual({
      sub: 'user-1',
      sid: 'sess-1',
    });
  });

  it('rejects a token signed with another secret', async () => {
    const other = new JwtService({
      secret: 'a-completely-different-secret-value!!',
    });
    const forged = await other.signAsync({ sub: 'user-1', sid: 'sess-1' });
    await expect(service.verifyAccessToken(forged)).rejects.toThrow();
  });

  it('rejects an unsigned token', async () => {
    const header = Buffer.from('{"alg":"none","typ":"JWT"}').toString(
      'base64url',
    );
    const body = Buffer.from('{"sub":"user-1","sid":"sess-1"}').toString(
      'base64url',
    );
    await expect(
      service.verifyAccessToken(`${header}.${body}.`),
    ).rejects.toThrow();
  });

  it('generates long, unique refresh tokens', () => {
    const tokens = new Set(
      Array.from({ length: 100 }, () => service.generateRefreshToken()),
    );
    expect(tokens.size).toBe(100);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('stores refresh tokens as a SHA-256 hash', () => {
    const hash = service.hashRefreshToken('abc');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(service.hashRefreshToken('abc')).toBe(hash);
    expect(service.hashRefreshToken('abd')).not.toBe(hash);
  });
});
