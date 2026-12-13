// Mağaza yardımcıları: puan/satış istatistikleri, favoriler, geri sayım, Gold
import { sb } from './supabase';
import { esc, t } from './lang';

export interface Stat { slug: string; rating: number | null; reviews: number; sold: number }

let statsP: Promise<Record<string, Stat>> | null = null;
/** Ürün başına puan ortalaması, yorum ve satış sayısı (+ en çok satan ilk 3 işareti) */
export function productStats(): Promise<Record<string, Stat & { best?: boolean }>> {
  if (statsP) return statsP;
  statsP = (async () => {
    const c = sb(); if (!c) return {};
    const { data } = await c.rpc('product_stats');
    const map: Record<string, Stat & { best?: boolean }> = {};
    (data ?? []).forEach((r: Stat) => (map[r.slug] = { ...r, rating: r.rating == null ? null : Number(r.rating) }));
    Object.values(map).filter((s) => s.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 3).forEach((s) => (s.best = true));
    return map;
  })();
  return statsP;
}

export function stars(r: number, size = ''): string {
  const full = Math.round(r);
  return `<span class="stars ${size}" aria-label="${r}/5">${'★'.repeat(full)}<span class="off">${'★'.repeat(5 - full)}</span></span>`;
}
export function ratingHtml(s?: Stat): string {
  if (!s || !s.reviews || s.rating == null) return '';
  return `<span class="rating">${stars(s.rating)} <b>${s.rating.toFixed(1)}</b> <span class="muted">(${s.reviews})</span></span>`;
}

// ─── Favoriler ───
let favP: Promise<Set<string>> | null = null;
export function favorites(): Promise<Set<string>> {
  if (favP) return favP;
  favP = (async () => {
    const c = sb(); if (!c) return new Set<string>();
    const { data: { session } } = await c.auth.getSession();
    if (!session) return new Set<string>();
    const { data } = await c.from('favorites').select('product_slug');
    return new Set((data ?? []).map((r: any) => r.product_slug as string));
  })();
  return favP;
}
/** Favori ekle/çıkar; giriş yoksa null döner */
export async function toggleFavorite(slug: string): Promise<boolean | null> {
  const c = sb(); if (!c) return null;
  const { data: { session } } = await c.auth.getSession();
  if (!session) return null;
  const set = await favorites();
  if (set.has(slug)) { await c.from('favorites').delete().eq('product_slug', slug); set.delete(slug); return false; }
  await c.from('favorites').insert({ product_slug: slug }); set.add(slug); return true;
}

// ─── Geri sayım ───
export function startCountdowns(root: ParentNode = document): number {
  const tick = () => root.querySelectorAll<HTMLElement>('[data-end]').forEach((el) => {
    let s = Math.max(0, Math.floor((new Date(el.dataset.end!).getTime() - Date.now()) / 1000));
    const dd = Math.floor(s / 86400); s %= 86400;
    const hh = Math.floor(s / 3600); s %= 3600;
    const mm = Math.floor(s / 60); const ss = s % 60;
    const p = (n: number) => String(n).padStart(2, '0');
    el.innerHTML = [[dd, t('time.d')], [hh, t('time.h')], [mm, t('time.m')], [ss, t('time.s')]]
      .map(([n, l]) => `<span><b>${p(n as number)}</b><small>${esc(String(l))}</small></span>`).join('');
  });
  tick();
  return window.setInterval(tick, 1000);
}

// ─── Gold ───
export async function myGold(): Promise<{ until: string | null; active: boolean; perks: any | null }> {
  const c = sb(); if (!c) return { until: null, active: false, perks: null };
  const { data: { session } } = await c.auth.getSession();
  if (!session) return { until: null, active: false, perks: null };
  const [{ data: p }, { data: perks }] = await Promise.all([
    c.from('profiles').select('gold_until').eq('id', session.user.id).maybeSingle(),
    c.rpc('gold_perks'),
  ]);
  const until = p?.gold_until ?? null;
  return { until, active: !!until && new Date(until) > new Date(), perks: perks ?? null };
}

/** Gumroad linkine indirim kodu ekler: gumroad.com/l/urun → gumroad.com/l/urun/KOD */
export function withOfferCode(url: string, code: string): string {
  if (!code) return url;
  try {
    const u = new URL(url);
    u.pathname = u.pathname.replace(/\/$/, '') + '/' + encodeURIComponent(code);
    return u.toString();
  } catch { return url; }
}
