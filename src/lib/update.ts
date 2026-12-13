// Yeni sürüm yayınlanınca açık sayfalar kendini yeniler.
// Oyun oynanırken sayfa kendiliğinden yenilenmez; "Yenile" uyarısı çıkar (oyun sunucuda kayıtlı, yenileyince kaldığı yerden devam eder).
import { base, esc, t } from './lang';

const mine = () => document.querySelector<HTMLMetaElement>('meta[name="ks-build"]')?.content ?? '';
let shown = false;

async function check() {
  if (shown || document.hidden) return;
  try {
    const r = await fetch(base() + 'version.json?t=' + Date.now(), { cache: 'no-store' });
    const { v } = await r.json();
    if (!v || v === mine()) return;
    const busy = !!document.querySelector('.gm-room') || !!document.querySelector('form :focus, textarea:focus') ;
    // aynı sürüm için bir kez otomatik yenile (önbellek eski sayfayı verirse döngüye girmesin)
    if (!busy && sessionStorage.getItem('ks_upd') !== v) { sessionStorage.setItem('ks_upd', v); location.reload(); return; }
    shown = true;
    const bar = document.createElement('div'); bar.className = 'upd-bar';
    bar.innerHTML = `<span>🔄 ${esc(t('upd.text'))}</span><button class="btn btn-sm btn-primary">${esc(t('upd.btn'))}</button>`;
    bar.querySelector('button')!.addEventListener('click', () => location.reload());
    document.body.appendChild(bar);
  } catch { /* çevrimdışı */ }
}

export function watchUpdates() {
  setTimeout(check, 4000);
  setInterval(check, 3 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  navigator.serviceWorker?.addEventListener('controllerchange', () => { /* yeni sw devraldı */ });
}
