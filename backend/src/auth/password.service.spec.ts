import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with Argon2id and never stores the password itself', async () => {
    const hash = await service.hash('correct horse battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain('correct horse battery');
  });

  it('salts every hash', async () => {
    const [a, b] = await Promise.all([
      service.hash('same password'),
      service.hash('same password'),
    ]);
    expect(a).not.toBe(b);
  });

  it('accepts the right password and rejects a wrong one', async () => {
    const hash = await service.hash('correct horse battery');
    expect(await service.verify(hash, 'correct horse battery')).toBe(true);
    expect(await service.verify(hash, 'Correct horse battery')).toBe(false);
  });

  it('returns false instead of throwing on a malformed hash', async () => {
    expect(await service.verify('not-a-hash', 'anything')).toBe(false);
  });

  it('always fails the dummy check used for unknown emails', async () => {
    expect(
      await service.verifyAgainstDummy('ledgerflow-timing-equaliser'),
    ).toBe(false);
  });
});
