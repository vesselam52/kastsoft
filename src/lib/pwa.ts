// Uygulama (PWA) kurulumu: service worker kaydı, "Ücretsiz indir" düğmeleri ve yardım penceresi.
import { base } from './lang';

let deferred: any = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const canPrompt = () => !!deferred;
export const onChange = (f: () => void) => listeners.add(f);

export function initPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(base() + 'sw.js', { scope: base() }).then((r) => r.update()).catch(() => {});
  }
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify(); });
  addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('ks_app', '1'); notify(); });
}

export async function installApp() {
  if (deferred) {
    deferred.prompt();
    const { outcome } = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (outcome === 'accepted') localStorage.setItem('ks_app', '1');
    deferred = null; notify();
    return;
  }
  const dlg = document.getElementById('app-help') as HTMLDialogElement | null;
  if (!dlg) return;
  dlg.dataset.os = isIOS() ? 'ios' : 'android';
  dlg.showModal();
}
