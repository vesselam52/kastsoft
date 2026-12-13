// Temsilci referansı: ziyaretçi ?ref=kod ile gelirse 30 gün hatırlanır
// ve Gumroad satın alma linklerine temsilcinin affiliate kimliği eklenir.
import { sb } from './supabase';

const KEY = 'ks_ref';
const DAYS = 30;

interface Stored { code: string; affiliateId?: string | null; ts: number }

function read(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Stored | null;
    if (!s) return null;
    if (Date.now() - s.ts > DAYS * 864e5) { localStorage.removeItem(KEY); return null; }
    return s;
  } catch { return null; }
}

export function captureRef(): void {
  const code = new URLSearchParams(location.search).get('ref');
  if (!code || !/^[a-zA-Z0-9_-]{2,40}$/.test(code)) return;
  const prev = read();
  // Son tıklanan temsilci linki geçerli olur.
  if (!prev || prev.code !== code) localStorage.setItem(KEY, JSON.stringify({ code, ts: Date.now() }));
}

/** Temsilci vitrininden gelenler için kodu kaydet */
export function setRef(code: string): void {
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(code)) return;
  const prev = read();
  if (!prev || prev.code !== code) localStorage.setItem(KEY, JSON.stringify({ code, ts: Date.now() }));
}

export function currentRef(): string | null { return read()?.code ?? null; }

async function affiliateId(): Promise<string | null> {
  const s = read();
  if (!s) return null;
  if (s.affiliateId !== undefined) return s.affiliateId;
  const c = sb();
  if (!c) return null;
  const { data } = await c.rpc('rep_affiliate_id', { code: s.code });
  const id = (data as string | null) ?? null;
  localStorage.setItem(KEY, JSON.stringify({ ...s, affiliateId: id }));
  return id;
}

export async function gumroadLink(url: string): Promise<string> {
  const code = read()?.code;
  if (!code) return url;
  const id = await affiliateId();
  try {
    const u = new URL(url);
    if (id) u.searchParams.set('affiliate_id', id);
    // Gumroad bu parametreyi satış bildiriminde (Ping) geri gönderir → satış temsilciye otomatik yazılır
    u.searchParams.set('ks_ref', code);
    return u.toString();
  } catch { return url; }
}
