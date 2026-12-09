import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hotp,
  otpauthUrl,
  totp,
  verifyTotp,
} from './totp.js';

// RFC 6238 Appendix B: SHA-1 seed "12345678901234567890", 8 digits.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
const RFC_VECTORS: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP (RFC 6238)', () => {
  it.each(RFC_VECTORS)('matches the RFC test vector at T=%i', (seconds, expected) => {
    expect(totp(RFC_SECRET, seconds * 1000, 8)).toBe(expected);
  });

  it('matches the RFC 4226 HOTP vectors for counters 0 and 9', () => {
    const secret = Buffer.from('12345678901234567890', 'ascii');
    expect(hotp(secret, 0)).toBe('755224');
    expect(hotp(secret, 9)).toBe('520489');
  });

  it('accepts one step of clock drift either way and returns the matched step', () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const previous = totp(secret, now - 30_000);
    const next = totp(secret, now + 30_000);
    const current = Math.floor(now / 30_000);
    expect(verifyTotp(secret, previous, now)).toBe(current - 1);
    expect(verifyTotp(secret, next, now)).toBe(current + 1);
    expect(verifyTotp(secret, totp(secret, now - 90_000), now)).toBeNull();
  });

  it('rejects malformed codes', () => {
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, '12345', Date.now())).toBeNull();
    expect(verifyTotp(secret, 'abcdef', Date.now())).toBeNull();
  });
});

describe('helpers', () => {
  it('round-trips base32', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
  });

  it('builds an otpauth URL authenticator apps understand', () => {
    const url = otpauthUrl({
      secret: 'JBSWY3DPEHPK3PXP',
      account: 'admin@codeforge.local',
      issuer: 'Webwright Academy',
    });
    expect(url).toMatch(/^otpauth:\/\/totp\/Webwright%20Academy%3Aadmin%40codeforge\.local\?/);
    expect(url).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(url).toContain('issuer=Webwright+Academy');
  });

  it('generates ten distinct recovery codes in the xxxxx-xxxxx format', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
  });
});
