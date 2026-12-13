// Arama motorları için site haritası (derlemede oluşur: sabit sayfalar + yayındaki ürünler + blog yazıları)
import type { APIRoute } from 'astro';
import { languages } from '../i18n';
import { buildTimePosts } from '../lib/blog';

async function products(): Promise<string[]> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL; const key = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const r = await fetch(`${url}/rest/v1/products?select=slug&published=eq.true`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    return r.ok ? (await r.json()).map((p: any) => p.slug) : [];
  } catch { return []; }
}

export const GET: APIRoute = async ({ site }) => {
  const base = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href;
  const pages = ['', 'products/', 'gold/', 'rep/', 'blog/', 'games/', 'ideas/', 'events/', 'leaderboard/', 'privacy/'];
  const [ps, posts] = await Promise.all([products(), buildTimePosts()]);
  const urls: { loc: string; mod?: string }[] = [];
  for (const l of languages) {
    pages.forEach((p) => urls.push({ loc: `${base}${l}/${p}` }));
    ps.forEach((s) => urls.push({ loc: `${base}${l}/product/?u=${encodeURIComponent(s)}` }));
    posts.forEach((p) => urls.push({ loc: `${base}${l}/blog/${p.slug}/`, mod: p.published_at.slice(0, 10) }));
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) =>
    `  <url><loc>${u.loc.replace(/&/g, '&amp;')}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
