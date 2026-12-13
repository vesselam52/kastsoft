// Tarayıcı tarafında dil ve çeviri yardımcıları.
export function pageLang(): string { return document.documentElement.lang || 'tr'; }

let dict: Record<string, string> | null = null;
export function t(key: string): string {
  if (!dict) {
    try { dict = JSON.parse(document.getElementById('i18n')?.textContent || '{}'); } catch { dict = {}; }
    // Panelden yapılan çeviri değişiklikleri
    try { Object.assign(dict!, JSON.parse(localStorage.getItem('ks_site') || '{}').overrides?.[pageLang()] || {}); } catch { /* yok say */ }
  }
  return dict![key] ?? key;
}

export function base(): string { return document.documentElement.dataset.base || '/'; }
export function href(path: string): string { return base().replace(/\/$/, '') + '/' + path.replace(/^\//, ''); }

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function safeUrl(u: string | null | undefined): string {
  if (!u) return '';
  return /^(https?:\/\/|#|\/)/i.test(u) ? u : '';
}
