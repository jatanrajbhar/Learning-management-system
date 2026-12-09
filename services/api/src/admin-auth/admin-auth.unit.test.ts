import { describe, expect, it } from 'vitest';
import { roleGrants } from './admin-auth.guard.js';
import { isIpAllowed } from './ip-allow-list.js';

describe('roleGrants', () => {
  it('"*" grants everything', () => {
    expect(roleGrants(['*'], ['courses.write', 'payments.refund'])).toBe(true);
  });
  it('requires every listed permission', () => {
    expect(roleGrants(['courses.read'], ['courses.read'])).toBe(true);
    expect(roleGrants(['courses.read'], ['courses.read', 'courses.write'])).toBe(false);
  });
  it('supports area wildcards like "enquiries.*"', () => {
    expect(roleGrants(['enquiries.*'], ['enquiries.reply'])).toBe(true);
    expect(roleGrants(['enquiries.*'], ['students.read'])).toBe(false);
  });
});

describe('isIpAllowed', () => {
  it('allows everything when the list is empty', () => {
    expect(isIpAllowed('198.51.100.7', [])).toBe(true);
  });
  it('matches exact addresses and IPv4 CIDR ranges', () => {
    const list = ['203.0.113.10', '198.51.100.0/24'];
    expect(isIpAllowed('203.0.113.10', list)).toBe(true);
    expect(isIpAllowed('198.51.100.200', list)).toBe(true);
    expect(isIpAllowed('198.51.101.1', list)).toBe(false);
    expect(isIpAllowed('::ffff:198.51.100.9', list)).toBe(true);
  });
  it('rejects malformed rules instead of allowing everything', () => {
    expect(isIpAllowed('10.0.0.1', ['10.0.0.0/40'])).toBe(false);
    expect(isIpAllowed('10.0.0.1', ['not-an-ip/8'])).toBe(false);
  });
});
