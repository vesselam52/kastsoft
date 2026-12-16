// KastSoft service worker.
// Sayfalar her zaman önce internetten alınır (uygulama hep güncel kalır);
// internet yoksa son kaydedilen kopya gösterilir.
const CACHE = 'ks-v2';
const SCOPE = self.registration.scope; // ör. https://vesselam52.github.io/kastsoft/

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([SCOPE, SCOPE + 'tr/', SCOPE + 'en/']).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return; // Supabase, Gumroad vb. dokunulmaz
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match(SCOPE)) || Response.error();
      }
    })());
    return;
  }
  // version.json ve adı sabit dosyalar: önce internet (eski sürüm takılı kalmasın)
  const u = new URL(req.url);
  if (!u.pathname.includes('/_astro/')) {
    e.respondWith((async () => {
      try { const res = await fetch(req, { cache: 'no-store' }); if (res.ok) (await caches.open(CACHE)).put(req, res.clone()); return res; }
      catch { return (await caches.match(req)) || Response.error(); }
    })());
    return;
  }
  // _astro/ dosyaları (adında sürüm kodu var): önbellekten hızlı ver, arkada yenile
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })());
});
