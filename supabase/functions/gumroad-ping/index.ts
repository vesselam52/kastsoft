// KastSoft · Gumroad Ping alıcısı (Supabase Edge Function, "Verify JWT" KAPALI olmalı)
// Gumroad her satış ve iadede bu adrese form verisi POST eder:
//   https://<proje>.supabase.co/functions/v1/gumroad-ping?k=<panelde gösterilen anahtar>
// Anahtar veritabanında (gumroad_config) kontrol edilir; satış gumroad_ingest() ile kaydedilir.
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('KastSoft Gumroad ping: ok');
  const k = new URL(req.url).searchParams.get('k') ?? '';
  const p: Record<string, string> = {};
  for (const [a, b] of new URLSearchParams(await req.text())) p[a] = b;
  const base = Deno.env.get('SUPABASE_URL')!;
  // Herkese açık (publishable) anahtar yeterli: gumroad_ingest gizli k anahtarını kendisi kontrol eder.
  const key = 'sb_publishable_iUdSl3pha0HLnmn8ofugNA_jJtBkdu9';
  const res = await fetch(`${base}/rest/v1/rpc/gumroad_ingest`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ k, p }),
  });
  const text = await res.text();
  // 5xx: Gumroad tekrar dener. Diğer durumlarda 200 dönülür (anahtar hatası tekrar denemeyle düzelmez).
  return new Response(text, { status: res.status >= 500 ? 503 : 200 });
});
