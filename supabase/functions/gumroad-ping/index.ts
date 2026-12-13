// KastSoft · Gumroad Ping alıcısı (Supabase Edge Function, "Verify JWT" KAPALI olmalı)
// Gumroad her satış ve iadede bu adrese form verisi POST eder:
//   https://<proje>.supabase.co/functions/v1/gumroad-ping?k=<panelde gösterilen anahtar>
// Anahtar veritabanında (gumroad_config) kontrol edilir; satış gumroad_ingest() ile kaydedilir.
// Panelde "iletme adresi" kayıtlıysa (Gumroad'da önceden olan Ping adresi), ping aynen oraya da gönderilir.
const KEY = 'sb_publishable_iUdSl3pha0HLnmn8ofugNA_jJtBkdu9'; // herkese açık anahtar; asıl kontrol k ile yapılır

const rpc = (base: string, fn: string, body: unknown) =>
  fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('KastSoft Gumroad ping: ok');
  const k = new URL(req.url).searchParams.get('k') ?? '';
  const raw = await req.text();
  const p: Record<string, string> = {};
  for (const [a, b] of new URLSearchParams(raw)) p[a] = b;
  const base = Deno.env.get('SUPABASE_URL')!;

  // Önceki adrese aynen ilet (imza başlığı da korunur). En fazla 4 sn beklenir.
  const forward = (async () => {
    try {
      const url = await (await rpc(base, 'gumroad_forward', { k })).json();
      if (typeof url !== 'string' || !url.startsWith('https://')) return;
      const h: Record<string, string> = { 'Content-Type': req.headers.get('content-type') ?? 'application/x-www-form-urlencoded' };
      const sig = req.headers.get('x-gumroad-signature');
      if (sig) h['X-Gumroad-Signature'] = sig;
      await fetch(url, { method: 'POST', headers: h, body: raw, signal: AbortSignal.timeout(4000) });
    } catch { /* iletme hatası KastSoft kaydını engellemez */ }
  })();

  const res = await rpc(base, 'gumroad_ingest', { k, p });
  const text = await res.text();
  await forward;
  // 5xx: Gumroad tekrar dener. Diğer durumlarda 200 dönülür (anahtar hatası tekrar denemeyle düzelmez).
  return new Response(text, { status: res.status >= 500 ? 503 : 200 });
});
