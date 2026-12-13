// Topluluk ve Tanış ortak yardımcıları
import { sb } from './supabase';
import { esc, href, pageLang, safeUrl, t } from './lang';
import { cachedSite } from './site';

export interface Me { id: string; username: string; display_name: string | null; role: string; email: string; username_chosen?: boolean }

let meP: Promise<Me | null> | null = null;
/** Giriş yapmış ve topluluğa katılabilen (18+, engelsiz) üye */
export function me(): Promise<Me | null> {
  if (meP) return meP;
  meP = (async () => {
    const c = sb(); if (!c) return null;
    const { data: { session } } = await c.auth.getSession();
    if (!session) return null;
    const { data } = await c.from('profiles').select('id, username, display_name, role, username_chosen').eq('id', session.user.id).maybeSingle();
    return data ? { ...(data as any), email: session.user.email ?? '' } : null;
  })();
  return meP;
}

/** Sayfayı girişe bağlar; giriş yoksa uyarı gösterir. 18+ değilse uyarı. */
export async function gate(root: HTMLElement): Promise<Me | null> {
  const m = await me();
  if (!m) {
    root.innerHTML = `<div class="card gate"><h2>👋 ${esc(t('soc.loginTitle'))}</h2><p class="muted">${esc(t('soc.loginText'))}</p>
      <a class="btn btn-primary" href="${esc(href(`${pageLang()}/login/?next=${encodeURIComponent(location.pathname + location.search)}`))}">${esc(t('nav.login'))}</a></div>`;
    return null;
  }
  if (m.username_chosen === false) {
    sessionStorage.setItem('ks_next', location.pathname + location.search);
    root.innerHTML = `<div class="card gate"><h2>🪪 ${esc(t('un.gateTitle'))}</h2><p class="muted">${esc(t('un.gateText'))}</p>
      <a class="btn btn-primary" href="${esc(href(`${pageLang()}/account/#username`))}">${esc(t('un.choose'))}</a></div>`;
    return null;
  }
  const { data: ok } = await sb()!.rpc('can_social');
  if (!ok) {
    root.innerHTML = `<div class="card gate"><h2>🔞 ${esc(t('soc.adultTitle'))}</h2><p class="muted">${esc(t('soc.adultText'))}</p>
      <a class="btn btn-ghost" href="${esc(href(`${pageLang()}/account/`))}">${esc(t('nav.account'))}</a></div>`;
    return null;
  }
  return m;
}

export const profUrl = (u: string) => href(`${pageLang()}/u/?n=${encodeURIComponent(u)}`);
export const msgUrl = (u: string) => href(`${pageLang()}/messages/?to=${encodeURIComponent(u)}`);

export function avatar(p: { avatar_url?: string | null; username?: string; display_name?: string | null }, size = 44): string {
  const name = p.display_name || p.username || '?';
  const url = safeUrl(p.avatar_url);
  const hue = [...(p.username || name)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 360;
  return url
    ? `<img class="av" src="${esc(url)}" alt="" width="${size}" height="${size}" loading="lazy" style="width:${size}px;height:${size}px">`
    : `<span class="av av-txt" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:hsl(${hue} 55% 42%)">${esc(name.trim()[0]?.toUpperCase() || '?')}</span>`;
}

export function nameHtml(p: { username: string; display_name?: string | null; is_verified?: boolean; gold?: boolean }, link = true): string {
  const n = `<b>${esc(p.display_name || p.username)}</b>${p.is_verified ? ' <span class="vf" title="' + esc(t('soc.verified')) + '">✔</span>' : ''}${p.gold ? ' <span class="gd" title="Gold">★</span>' : ''}`;
  return link ? `<a class="uname" href="${esc(profUrl(p.username))}">${n}</a>` : n;
}

export function ago(iso: string): string {
  const s = Math.max(1, (Date.now() - new Date(iso).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(pageLang(), { numeric: 'auto' });
  if (s < 60) return rtf.format(-Math.round(s), 'second');
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 604800) return rtf.format(-Math.round(s / 86400), 'day');
  return new Date(iso).toLocaleDateString(pageLang());
}

/** Gönderi metni: linkleri tıklanabilir yap, satır sonlarını koru */
export function textHtml(s: string): string {
  return esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow ugc">$1</a>').replace(/\n/g, '<br>');
}

export function errText(e: any): string {
  const m = String(e?.message || e || '');
  if (m.includes('RATE_LIMIT')) return t('soc.err.rate');
  if (m.includes('NO_TOKENS')) return t('soc.err.tokens');
  if (m.includes('TOKENS_OFF')) return t('soc.err.tokensOff');
  if (m.includes('BLOCKED')) return t('soc.err.blocked');
  if (m.includes('row-level security') || m.includes('FORBIDDEN')) return t('soc.err.forbidden');
  return m || t('soc.err.generic');
}

export function toast(msg: string, kind: 'ok' | 'err' = 'ok') {
  const el = document.createElement('div');
  el.className = `soc-toast ${kind}`; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 3200);
}

/** Görsel yükle (Storage 'social' kovası, kendi klasörü). Büyük görseller küçültülür. */
export async function uploadImage(file: File, uid: string, maxSide = 1600): Promise<string> {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error(t('soc.err.imgType'));
  let blob: Blob = file;
  if (file.type !== 'image/gif') {
    const img = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/webp', 0.85));
  }
  if (blob.size > 3 * 1024 * 1024) throw new Error(t('soc.err.imgSize'));
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${file.type === 'image/gif' ? 'gif' : 'webp'}`;
  const c = sb()!;
  const { error } = await c.storage.from('social').upload(path, blob, { contentType: file.type === 'image/gif' ? 'image/gif' : 'image/webp' });
  if (error) throw error;
  return c.storage.from('social').getPublicUrl(path).data.publicUrl;
}

// ─── Gönderi kartı ───────────────────────────────────────────────────────
export interface Post {
  id: string; user_id: string; group_id: string | null; group_name: string | null; group_slug: string | null;
  body: string; image_url: string | null; created_at: string;
  username: string; display_name: string | null; avatar_url: string | null; is_verified: boolean; gold: boolean;
  likes: number; comments: number; liked: boolean; mine: boolean;
}

export function postHtml(p: Post, isAdmin = false): string {
  const grp = p.group_slug ? ` <span class="muted small">→ <a href="${esc(href(`${pageLang()}/groups/?g=${p.group_slug}`))}">${esc(p.group_name)}</a></span>` : '';
  return `<article class="card post" data-post="${p.id}">
    <header><a href="${esc(profUrl(p.username))}">${avatar(p)}</a><div>${nameHtml(p)}${grp}<span class="muted small d">${esc(ago(p.created_at))}</span></div>
      <button class="icon-btn more" data-more aria-label="${esc(t('soc.more'))}">⋯</button>
      <div class="menu hidden" data-menu>${p.mine || isAdmin ? `<button data-del>🗑 ${esc(t('soc.delete'))}</button>` : ''}
        ${p.mine ? '' : `<button data-report>⚑ ${esc(t('soc.report'))}</button>`}</div></header>
    <div class="body">${textHtml(p.body)}</div>
    ${safeUrl(p.image_url) ? `<img class="pimg" src="${esc(p.image_url)}" alt="" loading="lazy">` : ''}
    <footer><button class="act ${p.liked ? 'on' : ''}" data-like>♥ <span>${p.likes}</span></button>
      <button class="act" data-cm>💬 <span>${p.comments}</span></button>
      ${p.mine ? '' : `<button class="act" data-gift title="${esc(t('soc.gift'))}">🎁</button>`}
      <button class="act" data-share data-url="${esc(profUrl(p.username))}" data-text="${esc('@' + p.username + ': ' + p.body.slice(0, 90))}" title="${esc(t('share.btn'))}">🔗</button></footer>
    <div class="cms hidden" data-cms></div>
  </article>`;
}

/** Gönderi listesindeki tüm düğmeleri bağlar */
export function wirePosts(root: HTMLElement, m: Me) {
  const c = sb()!;
  root.addEventListener('click', async (e) => {
    const el = e.target as HTMLElement;
    const card = el.closest<HTMLElement>('[data-post]'); if (!card) return;
    const id = card.dataset.post!;
    if (el.closest('[data-more]')) { card.querySelector('[data-menu]')!.classList.toggle('hidden'); return; }
    if (el.closest('[data-like]')) {
      const b = el.closest<HTMLElement>('[data-like]')!; const on = b.classList.contains('on'); const n = b.querySelector('span')!;
      b.classList.toggle('on', !on); n.textContent = String(Number(n.textContent) + (on ? -1 : 1));
      const { error } = on ? await c.from('post_likes').delete().eq('post_id', id).eq('user_id', m.id) : await c.from('post_likes').insert({ post_id: id });
      if (error) { b.classList.toggle('on', on); n.textContent = String(Number(n.textContent) + (on ? 1 : -1)); toast(errText(error), 'err'); }
      return;
    }
    if (el.closest('[data-del]')) {
      if (!confirm(t('soc.confirmDelete'))) return;
      const { error } = await c.from('posts').delete().eq('id', id);
      if (error) return toast(errText(error), 'err');
      card.remove(); return;
    }
    if (el.closest('[data-report]')) { card.querySelector('[data-menu]')!.classList.add('hidden'); reportDialog('post', id); return; }
    if (el.closest('[data-gift]')) {
      const { data } = await c.from('posts').select('user_id').eq('id', id).maybeSingle();
      if (data) giftDialog(data.user_id, card.querySelector('.uname b')?.textContent || '', 'post');
      return;
    }
    if (el.closest('[data-cm]')) { const box = card.querySelector<HTMLElement>('[data-cms]')!; box.classList.toggle('hidden'); if (!box.dataset.loaded) loadComments(box, id, m); return; }
    if (el.closest('[data-cdel]')) {
      const cid = el.closest<HTMLElement>('[data-c]')!.dataset.c!;
      const { error } = await c.from('comments').delete().eq('id', cid);
      if (error) return toast(errText(error), 'err');
      el.closest('[data-c]')!.remove(); return;
    }
    if (el.closest('[data-creport]')) { reportDialog('comment', el.closest<HTMLElement>('[data-c]')!.dataset.c!); return; }
  });
}

async function loadComments(box: HTMLElement, postId: string, m: Me) {
  const c = sb()!;
  box.dataset.loaded = '1';
  box.innerHTML = `<p class="muted small">${esc(t('common.loading'))}</p>`;
  const { data, error } = await c.from('comments').select('id, body, created_at, user_id').eq('post_id', postId).eq('hidden', false).order('created_at').limit(200);
  if (error) { box.innerHTML = `<p class="notice err">${esc(errText(error))}</p>`; return; }
  const ids = [...new Set((data ?? []).map((x: any) => x.user_id))];
  const { data: ps } = ids.length ? await c.from('pub_profiles').select('id, username, display_name, avatar_url, is_verified, gold').in('id', ids) : { data: [] as any[] };
  const byId = Object.fromEntries((ps ?? []).map((p: any) => [p.id, p]));
  const row = (x: any) => { const p = byId[x.user_id] ?? { username: '?' };
    return `<div class="cm" data-c="${x.id}">${avatar(p, 30)}<div><div>${nameHtml(p)} <span class="muted small">${esc(ago(x.created_at))}</span></div><div>${textHtml(x.body)}</div></div>
      ${x.user_id === m.id ? `<button class="icon-btn" data-cdel title="${esc(t('soc.delete'))}">✕</button>` : `<button class="icon-btn" data-creport title="${esc(t('soc.report'))}">⚑</button>`}</div>`; };
  box.innerHTML = `<div class="cm-list">${(data ?? []).map(row).join('')}</div>
    <form class="cm-form"><input name="b" maxlength="1000" required placeholder="${esc(t('soc.commentPh'))}"><button class="btn btn-sm btn-primary">${esc(t('soc.send'))}</button></form>`;
  box.querySelector('form')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement; const body = (f.elements.namedItem('b') as HTMLInputElement).value.trim(); if (!body) return;
    const { data: ins, error } = await c.from('comments').insert({ post_id: postId, body }).select('id, body, created_at, user_id').single();
    if (error) return toast(errText(error), 'err');
    byId[m.id] = byId[m.id] ?? { username: m.username, display_name: m.display_name };
    box.querySelector('.cm-list')!.insertAdjacentHTML('beforeend', row(ins));
    f.reset();
    const n = box.closest('[data-post]')!.querySelector('[data-cm] span')!; n.textContent = String(Number(n.textContent) + 1);
  });
}

// ─── Gönderi yazma kutusu ────────────────────────────────────────────────
export function composer(el: HTMLElement, m: Me, groupId: string | null, onPost: (p: Post) => void) {
  el.innerHTML = `<form class="card composer">
    <textarea name="body" maxlength="2000" rows="3" required placeholder="${esc(t('soc.composerPh'))}"></textarea>
    <div class="prev hidden"><img alt=""><button type="button" class="icon-btn" data-rm>✕</button></div>
    <div class="row"><label class="btn btn-sm btn-ghost">🖼 ${esc(t('soc.photo'))}<input type="file" accept="image/*" hidden></label>
      <span class="muted small cnt">0/2000</span><button class="btn btn-primary btn-sm">${esc(t('soc.share'))}</button></div></form>`;
  const f = el.querySelector('form')!; const ta = f.querySelector('textarea')!; const fi = f.querySelector<HTMLInputElement>('input[type=file]')!;
  let file: File | null = null;
  ta.addEventListener('input', () => { f.querySelector('.cnt')!.textContent = `${ta.value.length}/2000`; });
  fi.addEventListener('change', () => {
    file = fi.files?.[0] ?? null; if (!file) return;
    const pv = f.querySelector<HTMLElement>('.prev')!; pv.classList.remove('hidden'); pv.querySelector('img')!.src = URL.createObjectURL(file);
  });
  f.querySelector('[data-rm]')!.addEventListener('click', () => { file = null; fi.value = ''; f.querySelector('.prev')!.classList.add('hidden'); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = ta.value.trim(); if (!body) return;
    const btn = f.querySelector<HTMLButtonElement>('button.btn-primary')!; btn.disabled = true;
    try {
      const image_url = file ? await uploadImage(file, m.id) : null;
      const { data, error } = await sb()!.from('posts').insert({ body, image_url, group_id: groupId }).select('*').single();
      if (error) throw error;
      const { data: a } = await sb()!.from('pub_profiles').select('username, display_name, avatar_url, is_verified, gold').eq('id', m.id).single();
      onPost({ ...(data as any), ...(a as any), group_name: null, group_slug: null, likes: 0, comments: 0, liked: false, mine: true });
      f.reset(); file = null; f.querySelector('.prev')!.classList.add('hidden'); f.querySelector('.cnt')!.textContent = '0/2000';
    } catch (err) { toast(errText(err), 'err'); }
    btn.disabled = false;
  });
}

// ─── Dialoglar ───────────────────────────────────────────────────────────
function dialog(html: string): HTMLDialogElement {
  const d = document.createElement('dialog'); d.className = 'soc-dlg card';
  d.innerHTML = `<button class="icon-btn x" data-x aria-label="×">✕</button>${html}`;
  document.body.appendChild(d); d.showModal();
  d.addEventListener('close', () => d.remove());
  d.querySelector('[data-x]')!.addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  return d;
}

export function reportDialog(kind: 'user' | 'post' | 'comment' | 'message' | 'group', id: string, targetUser?: string) {
  const reasons = ['spam', 'abuse', 'fake', 'sexual', 'underage', 'scam', 'other'];
  const d = dialog(`<h3>⚑ ${esc(t('soc.reportTitle'))}</h3><form>
    <div class="chips">${reasons.map((r, i) => `<label class="chip-r"><input type="radio" name="r" value="${r}" ${i ? '' : 'checked'}> ${esc(t('soc.reason.' + r))}</label>`).join('')}</div>
    <textarea name="d" maxlength="1000" rows="3" placeholder="${esc(t('soc.reportPh'))}"></textarea>
    <p class="muted small">${esc(t('soc.reportNote'))}</p>
    <button class="btn btn-primary">${esc(t('soc.reportSend'))}</button></form>`);
  d.querySelector('form')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement; const fd = new FormData(f);
    let tu = targetUser ?? null;
    const c = sb()!;
    if (!tu && kind === 'post') tu = (await c.from('posts').select('user_id').eq('id', id).maybeSingle()).data?.user_id ?? null;
    if (!tu && kind === 'comment') tu = (await c.from('comments').select('user_id').eq('id', id).maybeSingle()).data?.user_id ?? null;
    if (!tu && kind === 'message') tu = (await c.from('messages').select('sender').eq('id', id).maybeSingle()).data?.sender ?? null;
    if (!tu && kind === 'group') tu = (await c.from('groups').select('owner').eq('id', id).maybeSingle()).data?.owner ?? null;
    if (!tu && kind === 'user') tu = id;
    const { error } = await c.from('reports').insert({ target_kind: kind, target_id: id, target_user: tu, reason: fd.get('r'), details: String(fd.get('d') || '').trim() || null });
    if (error) return toast(errText(error), 'err');
    d.close(); toast(t('soc.reportThanks'));
  });
}

export interface Gift { slug: string; emoji: string; name: Record<string, string>; price: number; category: string }
let giftsP: Promise<Gift[]> | null = null;
export const gifts = () => (giftsP ??= sb()!.from('gifts').select('slug, emoji, name, price, category').eq('active', true).order('sort').then(({ data }) => (data ?? []) as Gift[]));
export const tokensOn = () => cachedSite().settings?.features?.tokens === true;
export const fmtTok = (n: number) => new Intl.NumberFormat(pageLang(), { maximumFractionDigits: 2 }).format(n);

export async function giftDialog(target: string, targetName: string, ctx: 'profile' | 'message' | 'game' | 'post', onSent?: (emoji: string) => void) {
  if (!tokensOn()) { toast(t('soc.err.tokensOff'), 'err'); return; }
  const [list, { data: bal }] = await Promise.all([gifts(), sb()!.rpc('my_tokens')]);
  const L = pageLang();
  let balance = Number(bal ?? 0);
  const d = dialog(`<h3>🎁 ${esc(t('soc.giftTo').replace('{n}', targetName))}</h3>
    <p class="muted small">${esc(t('soc.balance'))}: <b data-bal>${fmtTok(balance)}</b> 🪙 · <a href="${esc(href(`${L}/account/#tokens`))}">${esc(t('soc.buyTokens'))}</a></p>
    <div class="gift-grid">${list.map((g) => `<button class="gift" data-g="${g.slug}" ${g.price > balance ? 'disabled' : ''}><span class="ge">${g.emoji}</span><span>${esc(g.name[L] || g.name.tr)}</span><b>${fmtTok(g.price)} 🪙</b></button>`).join('')}</div>
    <input data-note maxlength="200" placeholder="${esc(t('soc.giftNote'))}">
    <p class="muted small">${esc(t('soc.giftInfo'))}</p>`);
  d.querySelector('.gift-grid')!.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-g]'); if (!b || b.disabled) return;
    b.disabled = true;
    const { data, error } = await sb()!.rpc('send_gift', { target, gift: b.dataset.g, note: d.querySelector<HTMLInputElement>('[data-note]')!.value, ctx });
    if (error) { b.disabled = false; return toast(errText(error), 'err'); }
    balance = Number(data); d.querySelector('[data-bal]')!.textContent = fmtTok(balance);
    const g = list.find((x) => x.slug === b.dataset.g)!;
    flyGift(g.emoji); onSent?.(g.emoji);
    toast(t('soc.giftSent'));
    d.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((x) => { x.disabled = (list.find((y) => y.slug === x.dataset.g)!.price > balance); });
  });
}

/** Hediye animasyonu */
export function flyGift(emoji: string) {
  const el = document.createElement('div'); el.className = 'gift-fly'; el.textContent = emoji;
  document.body.appendChild(el); setTimeout(() => el.remove(), 1800);
}

// ─── Bildirim metni ──────────────────────────────────────────────────────
export function notifText(n: { kind: string; body?: string | null }, who: string): string {
  return t('soc.n.' + n.kind).replace('{u}', who) + (n.body && n.kind !== 'message' ? `: “${n.body}”` : '');
}

/** Kullanıcı adı hatalarını okunur metne çevirir */
export function unameErr(e: any): string {
  const m = String(e?.message ?? e);
  const w = m.match(/USERNAME_WAIT:(\S+)/);
  if (w) return t('un.err.WAIT').replace('{d}', new Date(w[1]).toLocaleString(pageLang() === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }));
  const k = m.match(/USERNAME_(FORMAT|RESERVED|BAD|TAKEN)/);
  return k ? t('un.err.' + k[1]) : t('common.error');
}
