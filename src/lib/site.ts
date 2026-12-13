// Yönetim panelinden gelen site ayarları: duyuru şeridi, renk, iletişim/sosyal medya,
// ana sayfa bölümleri, kategoriler, sayfalar, kampanyalar ve çeviri değişiklikleri.
// Hızlı açılış için son ayarlar tarayıcıda saklanır, arkada yenilenir.
import { sb } from './supabase';
import type { Localized } from './types';
import { loc } from './types';

export interface Category { slug: string; name: Localized; icon: string; sort: number; visible: boolean }
export interface PageLink { slug: string; title: Localized; in_footer: boolean; sort: number }
export interface Campaign { id: string; title: Localized; text: Localized; badge: string | null; link: string | null; ends_at: string | null; starts_at: string; sort: number; product_slugs?: string[] }
export interface SiteData {
  settings: Record<string, any>;
  categories: Category[];
  pages: PageLink[];
  campaigns: Campaign[];
  overrides: Record<string, Record<string, string>>; // lang -> key -> value
  at: number;
}

const KEY = 'ks_site';
const empty: SiteData = { settings: {}, categories: [], pages: [], campaigns: [], overrides: {}, at: 0 };

export function cachedSite(): SiteData {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return empty; }
}

let pending: Promise<SiteData> | null = null;
export function loadSite(): Promise<SiteData> {
  if (pending) return pending;
  const c = sb();
  if (!c) return (pending = Promise.resolve(cachedSite()));
  pending = (async () => {
    const now = new Date().toISOString();
    const [s, cat, pg, cp, ov] = await Promise.all([
      c.from('site_settings').select('key,value'),
      c.from('categories').select('*').order('sort'),
      c.from('pages').select('slug,title,in_footer,sort').eq('published', true).order('sort'),
      c.from('campaigns').select('id,title,text,badge,link,ends_at,starts_at,sort,product_slugs').eq('active', true).lte('starts_at', now).order('sort'),
      c.from('i18n_overrides').select('lang,key,value'),
    ]);
    if (s.error) return cachedSite(); // tablolar yoksa (eski kurulum) eskisiyle devam
    const settings: Record<string, any> = {};
    (s.data ?? []).forEach((r: any) => (settings[r.key] = r.value));
    const overrides: SiteData['overrides'] = {};
    (ov.data ?? []).forEach((r: any) => ((overrides[r.lang] ??= {})[r.key] = r.value));
    const data: SiteData = {
      settings,
      categories: (cat.data ?? []) as Category[],
      pages: (pg.data ?? []) as PageLink[],
      campaigns: ((cp.data ?? []) as Campaign[]).filter((x) => !x.ends_at || new Date(x.ends_at).getTime() > Date.now()),
      overrides,
      at: Date.now(),
    };
    localStorage.setItem(KEY, JSON.stringify(data));
    return data;
  })();
  return pending;
}

export const setting = (d: SiteData, group: string, key: string, fallback: any = undefined) =>
  d.settings?.[group]?.[key] ?? fallback;

export function catName(d: SiteData, slug: string, lang: string, fallback: string): string {
  const c = d.categories.find((x) => x.slug === slug);
  return (c && loc(c.name, lang)) || fallback;
}

// SSR ile basılmış metinlerde çeviri değişikliklerini uygula
export function applyOverrides(lang: string, dict: Record<string, string>, ov: Record<string, string> | undefined) {
  if (!ov || !Object.keys(ov).length) return;
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(ov)) if (dict[k] && dict[k] !== v) map.set(dict[k], v);
  if (!map.size) return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const swaps: [Text, string][] = [];
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const raw = n.nodeValue || '';
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (map.has(trimmed)) { swaps.push([n, raw.replace(trimmed, map.get(trimmed)!)]); continue; }
    // "✓ metin", "⬇ metin" gibi önekli düğümler
    for (const [from, to] of map) if (trimmed.endsWith(from) && trimmed.length - from.length <= 3) { swaps.push([n, raw.replace(from, to)]); break; }
  }
  swaps.forEach(([n, v]) => (n.nodeValue = v));
  document.querySelectorAll<HTMLElement>('[placeholder],[aria-label]').forEach((el) => {
    for (const a of ['placeholder', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v && map.has(v)) el.setAttribute(a, map.get(v)!);
    }
  });
  if (map.has(document.title.split(' · ')[0])) document.title = document.title.replace(document.title.split(' · ')[0], map.get(document.title.split(' · ')[0])!);
}
