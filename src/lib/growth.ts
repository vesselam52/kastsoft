// Büyüme özellikleri: davet et kazan, canlı satış bildirimi, bülten aboneliği.
import { sb } from './supabase';
import { esc, href, pageLang, t } from './lang';
import { loc } from './types';

// ─── Davet et kazan ─────────────────────────────────────────────────────────
// Davet linki: /tr/?inv=kullaniciadi. Kod 30 gün saklanır; üye olunca hesap sayfasında bağlanır.
const INV = 'ks_inv';
export function captureInvite() {
  const v = new URLSearchParams(location.search).get('inv');
  if (v && /^[A-Za-z0-9_]{3,24}$/.test(v)) localStorage.setItem(INV, JSON.stringify({ v, exp: Date.now() + 30 * 864e5 }));
}
export async function claimInvite(): Promise<boolean> {
  try {
    const raw = localStorage.getItem(INV); if (!raw) return false;
    const { v, exp } = JSON.parse(raw);
    if (exp < Date.now()) { localStorage.removeItem(INV); return false; }
    const { data } = await sb()!.rpc('claim_invite', { code: v });
    localStorage.removeItem(INV);
    return !!data;
  } catch { return false; }
}
export const inviteUrl = (username: string) => new URL(href(`${pageLang()}/?inv=${encodeURIComponent(username)}`), location.origin).href;

// ─── Canlı satış bildirimi ──────────────────────────────────────────────────
// Kişisel bilgi göstermez: "Biri az önce X'i aldı · 5 dk önce"
export async function liveSales() {
  const c = sb(); if (!c) return;
  if (sessionStorage.getItem('ks_ls_off') || /\/(admin|games\/play)\//.test(location.pathname)) return;
  const [{ data: sales }, { data: prods }] = await Promise.all([
    c.rpc('recent_sales', { lim: 8 }),
    c.from('products').select('slug,title,cover_url').eq('published', true),
  ]);
  const by = new Map((prods ?? []).map((p: any) => [p.slug, p]));
  const list = (sales ?? []).filter((s: any) => by.has(s.product_slug));
  if (!list.length) return;
  const L = pageLang();
  const ago = (d: string) => {
    const m = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 60000));
    return m < 60 ? t('ls.min').replace('{n}', String(m)) : m < 1440 ? t('ls.hour').replace('{n}', String(Math.round(m / 60))) : t('ls.day').replace('{n}', String(Math.round(m / 1440)));
  };
  let i = 0;
  const show = () => {
    if (sessionStorage.getItem('ks_ls_off')) return;
    const s = list[i++ % list.length]; const p: any = by.get(s.product_slug);
    document.querySelector('.ls-pop')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="ls-pop" role="status">
      ${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : '<span class="ls-ic">🛍️</span>'}
      <a href="${href(`${L}/product/?u=${encodeURIComponent(p.slug)}`)}"><span>${esc(t('ls.bought'))}</span><b>${esc(loc(p.title, L))}</b><small>${esc(ago(s.purchased_at))}</small></a>
      <button aria-label="✕">✕</button></div>`);
    const el = document.querySelector<HTMLElement>('.ls-pop')!;
    el.querySelector('button')!.addEventListener('click', () => { sessionStorage.setItem('ks_ls_off', '1'); el.remove(); });
    setTimeout(() => el.classList.add('out'), 6000);
    setTimeout(() => el.remove(), 6600);
    if (i < Math.min(list.length, 4)) setTimeout(show, 30000);
  };
  setTimeout(show, 12000);
}

// ─── Bülten ─────────────────────────────────────────────────────────────────
export function newsletterForm(form: HTMLFormElement) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = form.querySelector('input')!; const msg = form.querySelector<HTMLElement>('.nl-msg')!;
    const { error } = await sb()!.rpc('newsletter_subscribe', { e: inp.value.trim(), l: pageLang() });
    msg.textContent = error ? t(/BAD_EMAIL/.test(error.message) ? 'nl.bad' : 'common.error') : t('nl.ok');
    if (!error) inp.value = '';
  });
}
