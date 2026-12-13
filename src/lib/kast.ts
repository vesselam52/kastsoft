// "Kast" asistanı: sağ alttaki sohbet balonu.
// Önce Supabase Edge Function "kast" (Claude) denenir; anahtar yoksa ya da hata olursa
// sitedeki ürünlerden kendi kendine öneri yapan yerel asistan cevap verir.
import { sb, currentProfile } from './supabase';
import { esc, href, pageLang, t } from './lang';
import { fetchProducts, formatPrice } from './products';
import { loc, type Product } from './types';
import { currentRef } from './ref';

type Msg = { role: 'user' | 'assistant'; content: string; products?: string[] };
const FN = (import.meta.env.PUBLIC_SUPABASE_URL as string) + '/functions/v1/kast';
const KEY = import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string;
let remoteOff = sessionStorage.getItem('ks_kast_local') === '1';
let products: Product[] = [];

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const has = (q: string, words: string[]) => words.some((w) => q.includes(w));

// ─── Yerel asistan ─────────────────────────────────────────────────────────
function localAnswer(text: string, role: string): { reply: string; products: string[] } {
  const q = norm(text);
  if (has(q, ['gold', 'uyelik', 'membership', 'abonelik'])) return { reply: t('kast.a.gold'), products: products.filter((p) => p.gold_included).slice(0, 3).map((p) => p.slug) };
  if (has(q, ['temsilci', 'komisyon', 'rep ', 'representative', 'affiliate', 'para kazan', 'earn'])) return { reply: t('kast.a.rep'), products: [] };
  if (has(q, ['jeton', 'token', 'hediye', 'gift'])) return { reply: t('kast.a.token'), products: [] };
  if (has(q, ['oyun oyna', 'okey', 'batak', 'tavla', 'satranc', 'chess', 'backgammon'])) return { reply: t('kast.a.games'), products: [] };
  if (has(q, ['iade', 'refund', 'indir', 'download', 'lisans', 'license', 'destek', 'support', 'yardim', 'help'])) return { reply: t('kast.a.support'), products: [] };
  if (/^(selam|merhaba|mrb|sa|hey|hi|hello|naber)\b/.test(q) && q.length < 20) return { reply: t('kast.a.hello'), products: [] };
  if (role === 'rep' && has(q, ['mesaj', 'message', 'paylas', 'share'])) return { reply: t('kast.a.repmsg'), products: [] };

  // Ürün önerisi: kategori + kelime eşleşmesi
  const cats: [string, string[]][] = [['game', ['oyun', 'game']], ['mobile', ['mobil', 'telefon', 'android', 'ios', 'iphone', 'mobile', 'phone']],
    ['desktop', ['masaustu', 'bilgisayar', 'windows', 'pc', 'mac', 'desktop']], ['web', ['web', 'site']]];
  const wantCat = cats.find(([, w]) => has(q, w))?.[0];
  const wantFree = has(q, ['ucretsiz', 'bedava', 'free']);
  const wantCheap = has(q, ['ucuz', 'uygun', 'cheap', 'budget']);
  const stop = new Set(['bana', 'bir', 'icin', 'olan', 'oner', 'onerir', 'misin', 'var', 'neler', 'ne', 'the', 'for', 'and', 'recommend', 'some', 'what', 'with', 'istiyorum', 'ariyorum', 'looking', 'want', 'ucretsiz', 'bedava', 'free', 'oyun', 'game', 'mobil', 'web', 'site']);
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !stop.has(w));
  const scored = products.map((p) => {
    const hay = norm([loc(p.title, 'tr'), loc(p.title, 'en'), loc(p.short, 'tr'), loc(p.short, 'en'), loc(p.description, pageLang()), p.category, ...(p.platforms ?? [])].join(' '));
    let s = words.reduce((n, w) => n + (hay.includes(w) ? 2 : 0), 0);
    if (wantCat && p.category === wantCat) s += 5;
    if (wantCat && p.category !== wantCat) s = -99;
    if (wantFree && Number(p.price) === 0) s += 5;
    if (wantFree && Number(p.price) > 0 && !p.gold_included) s -= 2;
    if (p.featured) s += 0.5;
    return { p, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || (wantCheap ? Number(a.p.price) - Number(b.p.price) : 0));
  if (scored.length) return { reply: t('kast.a.found'), products: scored.slice(0, 3).map((x) => x.p.slug) };
  return { reply: t('kast.a.none'), products: products.filter((p) => p.featured).slice(0, 2).map((p) => p.slug) };
}

function localRepMessage(p: Product, channel: string, link: string): string {
  const L = pageLang();
  const name = loc(p.title, L); const about = loc(p.short, L);
  const price = Number(p.price) ? formatPrice(p, L, t('product.free')) : t('product.free');
  return t(channel === 'instagram' ? 'kast.rep.ig' : 'kast.rep.wa').replace('{name}', name).replace('{about}', about).replace('{price}', price).replace('{link}', link);
}

// ─── Uzak asistan (Claude) ─────────────────────────────────────────────────
async function remote(messages: Msg[], extra: Record<string, unknown> = {}): Promise<{ reply: string; products: string[] } | null> {
  if (remoteOff || !FN.startsWith('https://')) return null;
  try {
    const { data } = await sb()!.auth.getSession();
    const r = await fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${data.session?.access_token ?? KEY}` },
      body: JSON.stringify({ lang: pageLang(), messages: messages.map(({ role, content }) => ({ role, content })), ...extra }),
      signal: AbortSignal.timeout(30000),
    });
    if (r.status === 429) { const j = await r.json().catch(() => ({})); if (j.error === 'LIMIT') return { reply: t('kast.limit'), products: [] }; return null; }
    if (!r.ok) { if (r.status === 404 || r.status === 503) { remoteOff = true; sessionStorage.setItem('ks_kast_local', '1'); } return null; }
    return await r.json();
  } catch { remoteOff = true; sessionStorage.setItem('ks_kast_local', '1'); return null; }
}

/** Temsilci paneli için satış mesajı yazdır. */
export async function writeRepMessage(p: Product, channel: string, link: string): Promise<string> {
  const ask = t('kast.rep.ask').replace('{name}', loc(p.title, pageLang())).replace('{channel}', channel);
  const r = await remote([{ role: 'user', content: ask }], { mode: 'rep', link });
  return r?.reply || localRepMessage(p, channel, link);
}

// ─── Sohbet balonu ─────────────────────────────────────────────────────────
export async function initKast() {
  if (/\/(admin|games\/play)\//.test(location.pathname) || document.querySelector('.kast-fab')) return;
  const L = pageLang();
  const hist: Msg[] = JSON.parse(sessionStorage.getItem('ks_kast') || '[]');
  document.body.insertAdjacentHTML('beforeend', `
    <button class="kast-fab" aria-label="${esc(t('kast.open'))}" aria-expanded="false">💬<span>Kast</span></button>
    <section class="kast hidden" role="dialog" aria-label="Kast">
      <header><b>🤖 Kast</b><span class="muted small">${esc(t('kast.sub'))}</span><button class="x" aria-label="✕">✕</button></header>
      <div class="kast-msgs" aria-live="polite"></div>
      <div class="kast-chips"></div>
      <form class="kast-form"><input name="q" maxlength="500" autocomplete="off" placeholder="${esc(t('kast.ph'))}"><button class="btn btn-primary btn-sm">➤</button></form>
    </section>`);
  const fab = document.querySelector<HTMLButtonElement>('.kast-fab')!;
  const box = document.querySelector<HTMLElement>('.kast')!;
  const list = box.querySelector<HTMLElement>('.kast-msgs')!;
  const chips = box.querySelector<HTMLElement>('.kast-chips')!;
  const form = box.querySelector<HTMLFormElement>('.kast-form')!;
  let role = 'guest'; let loaded = false; let busy = false;

  const card = (slug: string) => {
    const p = products.find((x) => x.slug === slug); if (!p) return '';
    return `<a class="kast-p" href="${href(`${L}/product/?u=${encodeURIComponent(p.slug)}`)}">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : '<span>📦</span>'}
      <span><b>${esc(loc(p.title, L))}</b><small>${esc(formatPrice(p, L, t('product.free')))}${p.gold_included ? ' · ★ Gold' : ''}</small></span></a>`
      + (role === 'rep' || role === 'admin' ? `<button class="btn btn-sm btn-ghost" data-repmsg="${esc(p.slug)}">✍️ ${esc(t('kast.writeMsg'))}</button>` : '');
  };
  const draw = () => {
    list.innerHTML = `<div class="km bot">${esc(t('kast.hello'))}</div>` + hist.map((m) =>
      `<div class="km ${m.role === 'user' ? 'me' : 'bot'}">${esc(m.content).replace(/\n/g, '<br>')}${(m.products ?? []).map(card).join('')}</div>`).join('')
      + (busy ? '<div class="km bot typing"><i></i><i></i><i></i></div>' : '');
    list.scrollTop = list.scrollHeight;
    sessionStorage.setItem('ks_kast', JSON.stringify(hist.slice(-20)));
  };
  const quick = () => {
    const qs = ['kast.q.game', 'kast.q.free', 'kast.q.gold', 'kast.q.rep'];
    if (role === 'rep' || role === 'admin') qs.push('kast.q.repmsg');
    chips.innerHTML = qs.map((k) => `<button class="chip" data-q="${esc(t(k))}">${esc(t(k))}</button>`).join('');
  };
  const ask = async (text: string) => {
    if (busy || !text.trim()) return;
    hist.push({ role: 'user', content: text.trim().slice(0, 500) }); busy = true; draw();
    const r = (await remote(hist)) ?? localAnswer(text, role);
    busy = false; hist.push({ role: 'assistant', content: r.reply, products: r.products }); draw();
  };
  const open = async (on: boolean) => {
    box.classList.toggle('hidden', !on); fab.setAttribute('aria-expanded', String(on)); fab.classList.toggle('on', on);
    if (on && !loaded) {
      loaded = true;
      const [{ products: ps }, me] = await Promise.all([fetchProducts(), currentProfile().catch(() => null)]);
      products = ps; role = me?.role ?? 'guest'; quick(); draw();
    }
    if (on) form.q.focus();
  };
  fab.addEventListener('click', () => open(box.classList.contains('hidden')));
  box.querySelector('.x')!.addEventListener('click', () => open(false));
  chips.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-q]'); if (b) ask(b.dataset.q!); });
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = form.q.value; form.q.value = ''; ask(v); });
  draw();
  // Temsilci mesajı isteğinde ilk önerilen ürün için hazır mesaj
  list.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-repmsg]'); if (!b) return;
    const p = products.find((x) => x.slug === b.dataset.repmsg); if (!p) return;
    const me = await currentProfile();
    const link = new URL(href(`${L}/product/?u=${encodeURIComponent(p.slug)}&ref=${encodeURIComponent(me?.ref_code ?? currentRef() ?? '')}`), location.origin).href;
    hist.push({ role: 'assistant', content: await writeRepMessage(p, 'WhatsApp', link) }); draw();
  });
}
