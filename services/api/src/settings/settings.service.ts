import { Injectable } from '@nestjs/common';
import { SETTING_DEFAULTS } from '@codeforge/validation';
import { PrismaService } from '../database/prisma.service.js';

const CACHE_MS = 30_000;

export interface Supplier {
  legalName: string;
  /** Empty until the company registers for GST. */
  gstin: string;
  address: string;
  stateCode: string;
  sacCode: string;
  gstRateBps: number;
  ready: boolean;
}

/**
 * Reads admin-editable settings from the Setting table, falling back to the defaults in
 * @codeforge/validation. Values are cached for 30 seconds per process.
 */
@Injectable()
export class SettingsService {
  private readonly cache = new Map<string, { value: unknown; at: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const row = await this.prisma.setting.findUnique({ where: { key } });
    const value = (row?.value ?? fallback) as T;
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  maxActiveSessions(): Promise<number> {
    return this.get('auth.maxActiveSessions', SETTING_DEFAULTS['auth.maxActiveSessions'] as number);
  }

  gstRateBps(): Promise<number> {
    return this.get('gst.rateBps', SETTING_DEFAULTS['gst.rateBps'] as number);
  }

  /**
   * Supplier details for checkout and tax invoices (SPEC §2.13). `ready` is false until the
   * company details have been saved in ADMIN Settings; production checkout refuses to open
   * until then, and local invoices are marked as specimens.
   */
  async supplier(): Promise<Supplier> {
    const [legalName, gstin, address, stateCode, isPlaceholder, sacCode, gstRateBps] =
      await Promise.all([
        this.get<string>('company.legalName', ''),
        this.get<string>('company.gstin', ''),
        this.get<string>('company.address', ''),
        this.get<string>('company.stateCode', ''),
        this.get<boolean>('company.isPlaceholder', true),
        this.get<string>('gst.sacCode', SETTING_DEFAULTS['gst.sacCode']),
        this.gstRateBps(),
      ]);
    const real = (v: string) => (/\[|\(placeholder\)/i.test(v) ? '' : v);
    const s = { legalName: real(legalName), gstin: real(gstin), address: real(address), stateCode };
    return {
      ...s,
      sacCode,
      gstRateBps,
      ready:
        isPlaceholder === false && Boolean(s.legalName && s.address && /^\d{2}$/.test(stateCode)),
    };
  }

  adminIpAllowList(): Promise<string[]> {
    return this.get<string[]>('security.adminIpAllowList', []);
  }

  /** Tests and the admin settings screen call this after writing a value. */
  invalidate(key?: string): void {
    if (key) this.cache.delete(key);
    else this.cache.clear();
  }
}
