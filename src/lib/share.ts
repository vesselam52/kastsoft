// Her yerde kullanılan paylaş düğmesi: <button data-share data-url=".." data-text="..">
// Telefonda sistemin paylaşım menüsü, bilgisayarda WhatsApp / Telegram / X / Facebook / bağlantıyı kopyala.
// Temsilcinin bağlantısına ref kodu, normal üyenin bağlantısına davet kodu eklenir.
import { esc, t } from './lang';
import { currentProfile } from './supabase';

let tag: Promise<string> | null = null;
function myTag(): Promise<string> {
  tag ??= currentProfile().then((p: any) => (!p ? '' : (p.role === 'rep' || p.role === 'admin') && p.ref_code ? `ref=${encodeURIComponent(p.ref_code)}` : `inv=${encodeURIComponent(p.username)}`)).catch(() => '');
  return tag;
}
async function withTag(url: string) {
  const tg = await myTag();
  if (!tg) return url;
  const u = new URL(url, location.href);
  if (u.origin !== location.origin || u.searchParams.has('ref') || u.searchParams.has('inv')) return u.href;
  const [k, v] = tg.split('=');
  u.searchParams.set(k, decodeURIComponent(v));
  return u.href;
}

/** Paylaş düğmesi HTML'i */
export const shareBtn = (url = '', text = '', cls = 'btn btn-ghost btn-sm', label?: string) =>
  `<button type="button" class="${cls}" data-share data-url="${esc(url)}" data-text="${esc(text)}">🔗 ${esc(label ?? t('share.btn'))}</button>`;

function closeMenu() { document.querySelector('.share-pop')?.remove(); }

export async function shareIt(url: string, text: string, anchor?: HTMLElement) {
  const link = await withTag(url || location.href);
  const msg = text || document.title;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: msg, text: msg, url: link }); } catch { /* vazgeçti */ }
    return;
  }
  closeMenu();
  const e = encodeURIComponent;
  const pop = document.createElement('div'); pop.className = 'share-pop'; pop.setAttribute('role', 'dialog');
  pop.innerHTML = `<b>${esc(t('share.title'))}</b>
    <a target="_blank" rel="noopener" href="https://wa.me/?text=${e(msg + ' ' + link)}">🟢 WhatsApp</a>
    <a target="_blank" rel="noopener" href="https://t.me/share/url?url=${e(link)}&text=${e(msg)}">✈️ Telegram</a>
    <a target="_blank" rel="noopener" href="https://x.com/intent/post?text=${e(msg)}&url=${e(link)}">✖️ X</a>
    <a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${e(link)}">📘 Facebook</a>
    <button type="button" data-copy-link>📋 ${esc(t('share.copy'))}</button>`;
  document.body.appendChild(pop);
  const r = anchor?.getBoundingClientRect();
  const left = r ? Math.min(Math.max(8, r.left), innerWidth - 220) : innerWidth / 2 - 105;
  const top = r ? (r.bottom + 230 > innerHeight ? Math.max(8, r.top - 236) : r.bottom + 6) : innerHeight / 3;
  Object.assign(pop.style, { left: left + 'px', top: top + 'px' });
  pop.querySelector('[data-copy-link]')!.addEventListener('click', async (ev) => {
    try { await navigator.clipboard.writeText(link); (ev.target as HTMLElement).textContent = '✅ ' + t('share.copied'); } catch { prompt(t('share.copy'), link); }
    setTimeout(closeMenu, 900);
  });
  pop.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setTimeout(closeMenu, 200)));
  setTimeout(() => document.addEventListener('click', function off(ev) {
    if (!pop.contains(ev.target as Node)) { closeMenu(); document.removeEventListener('click', off); }
  }), 0);
}

/** Sayfadaki tüm [data-share] düğmelerini dinler (bir kez çağrılır) */
export function initShare() {
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-share]');
    if (!b || b.closest('.blog-share')) return;
    e.preventDefault();
    shareIt(b.dataset.url || '', b.dataset.text || '', b);
  });
}
