import type { Product } from './types';
import { loc } from './types';
import { esc, href, safeUrl, t } from './lang';
import { formatPrice } from './products';
import { cachedSite, catName } from './site';
import { ratingHtml, type Stat } from './store';

const palettes = [['#ff5b45', '#7b2ff7'], ['#3a7bd5', '#00d2ff'], ['#f7971e', '#ffd200'], ['#11998e', '#38ef7d'], ['#c33764', '#1d2671']];

export function coverHtml(p: Product, lang: string, cls = 'cover'): string {
  const url = safeUrl(p.cover_url);
  const title = loc(p.title, lang);
  if (url) return `<img class="${cls}" src="${esc(url)}" alt="${esc(title)}" loading="lazy">`;
  const [a, b] = palettes[(p.slug.length + p.slug.charCodeAt(0)) % palettes.length];
  return `<div class="cover-fallback" style="background:linear-gradient(135deg,${a},${b})" aria-hidden="true">${esc(title.charAt(0))}</div>`;
}

export function badgesHtml(p: Product): string {
  const lang = document.documentElement.lang;
  const b = [`<span class="badge">${esc(catName(cachedSite(), p.category, lang, t('cat.' + p.category)))}</span>`];
  if (p.gold_included) b.push(`<span class="badge badge-gold">★ ${esc(t('product.goldIncluded'))}</span>`);
  if (p.play_url || p.demo_url) b.push(`<span class="badge badge-accent">${esc(t('product.demo'))}</span>`);
  return `<div class="badges">${b.join('')}</div>`;
}

export function productCard(p: Product, lang: string, st?: Stat & { best?: boolean }): string {
  return `<a class="product-card" href="${href(`${lang}/product/?u=${encodeURIComponent(p.slug)}`)}">
    ${coverHtml(p, lang)}
    <div class="body">
      ${badgesHtml(p)}${st?.best ? `<span class="badge badge-accent best">🔥 ${esc(t('store.best'))}</span>` : ''}
      <h3>${esc(loc(p.title, lang))}</h3>
      ${ratingHtml(st)}
      <p class="desc">${esc(loc(p.short, lang))}</p>
      <div class="meta"><span class="price">${esc(formatPrice(p, lang, t('product.free')))}</span><span class="link">→</span></div>
    </div>
  </a>`;
}

const medal = ['🥇', '🥈', '🥉'];
const lvlIcon: Record<string, string> = { bronze: '🥉', silver: '🥈', gold: '🥇' };
/** Sıralama kartı (ana sayfa ve aylık sıralama) */
export function repCard(r: any, rank: number, lang: string): string {
  const name = r.display_name || r.username;
  const av = safeUrl(r.avatar_url)
    ? `<img class="rc-av" src="${esc(r.avatar_url)}" alt="" loading="lazy">`
    : `<span class="rc-av">${esc(name.charAt(0).toUpperCase())}</span>`;
  let earn = '';
  if (r.commission != null) {
    try { earn = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : lang, { style: 'currency', currency: r.currency || 'USD', maximumFractionDigits: 0 }).format(r.commission); } catch { earn = String(r.commission); }
  }
  return `<a class="rep-card card" href="${href(`${lang}/t/?u=${encodeURIComponent(r.username)}`)}">
    <span class="rc-rank">${rank <= 3 ? medal[rank - 1] : '#' + rank}</span>${av}
    <b>${esc(name)}${r.verified ? ' <span class="tick" title="✔">✔</span>' : ''}</b>
    <span class="muted small">${lvlIcon[r.level] ?? ''} ${esc(t('rep.lvl.' + r.level))} · ${r.sales} ${esc(t('rep.board.sales'))}</span>
    ${earn ? `<span class="rc-earn">${esc(earn)}</span>` : ''}
  </a>`;
}
