// Blog: yazı görünümü hem derlemede (arama motorları için statik sayfa) hem tarayıcıda kullanılır.
import { esc } from './lang';
import { mdLite } from './md';
import { loc } from './types';

export interface BlogPost {
  slug: string; title: Record<string, string>; summary: Record<string, string>; body: Record<string, string>;
  cover_url: string | null; tags: string[]; product_slugs: string[]; published_at: string; views?: number;
}
export const BLOG_COLS = 'slug,title,summary,body,cover_url,tags,product_slugs,published_at,views';

export function readMinutes(text: string) { return Math.max(1, Math.round((text || '').split(/\s+/).length / 200)); }

export function postArticle(p: BlogPost, lang: string, d: { min: string; back: string; backUrl: string }): string {
  const body = loc(p.body, lang);
  return `<p><a class="link" href="${esc(d.backUrl)}">← ${esc(d.back)}</a></p>
    <h1>${esc(loc(p.title, lang))}</h1>
    <p class="muted small">${esc(new Date(p.published_at).toLocaleDateString(lang, { dateStyle: 'long' }))} · ${readMinutes(body)} ${esc(d.min)}${(p.tags ?? []).map((x) => ` · <a class="link" href="${esc(d.backUrl)}?tag=${encodeURIComponent(x)}">#${esc(x)}</a>`).join('')}</p>
    ${p.cover_url ? `<img class="blog-cover" src="${esc(p.cover_url)}" alt="">` : ''}
    <div class="blog-body">${mdLite(body)}</div>`;
}

export function postCard(p: BlogPost, lang: string, url: string, min: string): string {
  return `<a class="card blog-card" href="${esc(url)}">
    ${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="" loading="lazy">` : '<div class="blog-ph">📰</div>'}
    <div><h3>${esc(loc(p.title, lang))}</h3><p class="muted">${esc(loc(p.summary, lang))}</p>
    <span class="muted small">${esc(new Date(p.published_at).toLocaleDateString(lang, { dateStyle: 'medium' }))} · ${readMinutes(loc(p.body, lang))} ${esc(min)}</span></div></a>`;
}

/** Derleme sırasında yayındaki yazıları çeker (hata olursa boş liste). */
export async function buildTimePosts(): Promise<BlogPost[]> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL; const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const r = await fetch(`${url}/rest/v1/blog_posts?select=${BLOG_COLS}&published=eq.true&order=published_at.desc`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}
