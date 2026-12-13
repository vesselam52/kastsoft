// Temsilci sistemi ortak yardımcıları
import { cachedSite } from './site';
import { href } from './lang';

export interface RepLevels { silver_at: number; gold_at: number; rate_bronze: number; rate_silver: number; rate_gold: number; rate_tokens: number; prize?: Record<string, string>; share_text?: Record<string, string>; show_top?: boolean }
export const defaultLevels: RepLevels = { silver_at: 20, gold_at: 50, rate_bronze: 10, rate_silver: 12.5, rate_gold: 15, rate_tokens: 50 };

export function repLevels(from?: Partial<RepLevels> | null): RepLevels {
  return { ...defaultLevels, ...(cachedSite().settings?.reps ?? {}), ...(from ?? {}) };
}

export const levelIcon: Record<string, string> = { bronze: '🥉', silver: '🥈', gold: '🥇' };

/** Temsilci koduyla site linki (ör. ürün sayfası) */
export function repUrl(code: string, path = ''): string {
  const u = new URL(href(path || `${document.documentElement.lang}/`), location.origin);
  u.searchParams.set('ref', code);
  return u.toString();
}

export function money(n: number | null | undefined, cur = 'USD', lang = document.documentElement.lang): string {
  if (n == null) return '–';
  try { return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : lang, { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n); }
  catch { return `${Math.round(n)} ${cur}`; }
}
