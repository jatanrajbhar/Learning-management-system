/**
 * Optional admin IP allow-list (SPEC §3). Entries are exact addresses or IPv4 CIDR ranges,
 * e.g. ["203.0.113.10", "198.51.100.0/24"]. An empty list allows every address.
 */
export function isIpAllowed(ip: string, allowList: readonly string[]): boolean {
  if (allowList.length === 0) return true;
  const address = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return allowList.some((entry) => {
    const rule = entry.trim();
    if (!rule.includes('/')) return rule === address || rule === ip;
    const [base, bitsText] = rule.split('/');
    const bits = Number(bitsText);
    const a = ipv4ToInt(address);
    const b = ipv4ToInt(base ?? '');
    if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (a & mask) >>> 0 === (b & mask) >>> 0;
  });
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!/^\d{1,3}$/.test(part) || n > 255) return null;
    value = (value << 8) + n;
  }
  return value >>> 0;
}
