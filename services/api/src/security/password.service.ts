import { Injectable, type OnModuleInit } from '@nestjs/common';
import { argon2id, hash, needsRehash, verify } from 'argon2';

/**
 * argon2id with the OWASP Password Storage Cheat Sheet baseline (m = 19 MiB, t = 2, p = 1).
 * Heavier settings make login a denial-of-service lever; this is the recommended balance.
 */
const PARAMS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService implements OnModuleInit {
  private dummyHash = '';

  async onModuleInit(): Promise<void> {
    // Verified against when the account does not exist, so the response time does not reveal it.
    this.dummyHash = await hash('not-a-real-password-placeholder', PARAMS);
  }

  hash(password: string): Promise<string> {
    return hash(password, PARAMS);
  }

  async verify(passwordHash: string | null | undefined, password: string): Promise<boolean> {
    try {
      const ok = await verify(passwordHash ?? this.dummyHash, password);
      return ok && Boolean(passwordHash);
    } catch {
      return false;
    }
  }

  /** True when a stored hash uses older parameters and should be upgraded after a successful login. */
  needsRehash(passwordHash: string): boolean {
    try {
      return needsRehash(passwordHash, PARAMS);
    } catch {
      return true;
    }
  }
}
