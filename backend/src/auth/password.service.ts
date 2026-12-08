import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

// Argon2id (the library default) with OWASP's recommended minimum settings:
// 19 MiB memory, 2 iterations, 1 lane.
const HASH_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

@Injectable()
export class PasswordService {
  /** Hash used when an email is unknown, so login takes the same time either way. */
  private dummyHash: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, HASH_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Spend the same work as a real check, then fail. */
  async verifyAgainstDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash('ledgerflow-timing-equaliser');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
