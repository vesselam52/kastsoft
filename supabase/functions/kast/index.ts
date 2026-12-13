// KastSoft · "Kast" yapay zekâ asistanı (Supabase Edge Function, "Verify JWT" KAPALI olmalı: misafirler de kullanır)
// Gerekli gizli değişken (Edge Functions > Secrets): ANTHROPIC_API_KEY
// Kendiliğinden gelenler: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// İstek: POST { mode: 'chat' | 'rep', lang, messages: [{role, content}], product? , channel?, link? }
// Cevap: { reply: string, products: string[] }  (products = önerilen ürünlerin slug'ları)
import Anthropic from 'npm:@anthropic-ai/sdk';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk/helpers/zod';
import { z } from 'npm:zod';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const Answer = z.object({ reply: z.string(), products: z.array(z.string()) });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST' }, 405);
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'NO_KEY' }, 503);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'BAD_REQUEST' }, 400); }
  const lang = body.lang === 'en' ? 'en' : 'tr';
  const mode = body.mode === 'rep' ? 'rep' : 'chat';
  const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-12)
    .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m: any) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'BAD_REQUEST' }, 400);

  // Kim? (giriş yapmışsa kullanıcı, değilse IP özeti)
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  let uid: string | null = null; let role = 'guest';
  if (token.split('.').length === 3) {
    const { data } = await db.auth.getUser(token);
    uid = data.user?.id ?? null;
    if (uid) role = (await db.from('profiles').select('role').eq('id', uid).single()).data?.role ?? 'user';
  }
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
  const ipHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ks' + ip))))
    .slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');

  // Ayarlar ve günlük sınır
  const { data: cfg } = await db.from('site_settings').select('value').eq('key', 'ai').maybeSingle();
  if (cfg?.value?.enabled === false) return json({ error: 'OFF' }, 503);
  const limit = Math.max(1, Number(cfg?.value?.daily_limit ?? 30)) * (uid ? 1 : 0.5);
  const since = new Date(Date.now() - 864e5).toISOString();
  const q = db.from('ai_usage').select('id', { count: 'exact', head: true }).gte('created_at', since);
  const { count } = await (uid ? q.eq('user_id', uid) : q.eq('ip_hash', ipHash));
  if ((count ?? 0) >= limit) return json({ error: 'LIMIT' }, 429);
  if (mode === 'rep' && role !== 'rep' && role !== 'admin') return json({ error: 'FORBIDDEN' }, 403);

  // Ürün kataloğu ve site bilgileri
  const { data: prods } = await db.from('products').select('slug,category,title,short,price,currency,gold_included,platforms,play_url,demo_url').eq('published', true).order('sort');
  const catalog = (prods ?? []).map((p: any) => ({
    slug: p.slug, category: p.category, name: p.title?.[lang] || p.title?.tr, about: p.short?.[lang] || p.short?.tr,
    price: Number(p.price) ? `${p.price} ${p.currency}` : 'free', gold_included: p.gold_included, platforms: p.platforms, try_in_browser: !!p.play_url, demo: !!p.demo_url,
  }));
  const slugs = new Set(catalog.map((p) => p.slug));

  const system = `You are "Kast", the friendly assistant of KastSoft, a site where ertekin sells his own software (desktop and mobile apps, games, web projects) and which also has a community.
Reply in ${lang === 'tr' ? 'Turkish (samimi ama saygılı)' : 'English'}. Keep replies short: 1-4 sentences, plain text, no markdown headings.
Facts you may use:
- Products are bought through Gumroad; there are free demos and some games can be played in the browser.
- Gold membership: $2.99/month on Gumroad. Some products are free or discounted for Gold; Gold members get special events (live streams, early access, beta tests) and can send site tokens.
- Tokens are used only for gifts and cosmetics, never for betting, and cannot be cashed out.
- Anyone can apply to become a KastSoft representative (rep); reps earn 10% commission on their customers' purchases, up to 15% at higher levels.
- Community features: profiles, posts, groups, messages, games (okey, batak, tavla, chess) with no betting. Members must be 18+.
- Never use the words "flört" or "dating"; call the meeting section "Tanış" / "Meet".
- Only recommend products from the catalog below and put their slugs in "products" (max 3). If nothing fits, say so honestly and suggest the idea box.
- Do not invent prices, discounts or features that are not listed.
Catalog (JSON): ${JSON.stringify(catalog)}`
    + (mode === 'rep' ? `\nThe user is a KastSoft representative. Write a ready-to-send sales message for the product and channel they ask about (WhatsApp, Instagram, Telegram, etc.), friendly, honest, max 600 characters, with 1-3 fitting emojis. Include their link exactly as given: ${String(body.link ?? '').slice(0, 300)}` : '');

  const client = new Anthropic({ apiKey });
  try {
    const res = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: zodOutputFormat(Answer) },
      system,
      messages: msgs,
    } as any);
    await db.from('ai_usage').insert({ user_id: uid, ip_hash: uid ? null : ipHash, mode, tokens: (res.usage?.input_tokens ?? 0) + (res.usage?.output_tokens ?? 0) });
    if (res.stop_reason === 'refusal' || !res.parsed_output) return json({ error: 'REFUSED' }, 502);
    const out = res.parsed_output as z.infer<typeof Answer>;
    return json({ reply: out.reply, products: out.products.filter((s) => slugs.has(s)).slice(0, 3) });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'BUSY' }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'NO_KEY' }, 503);
    console.error(e);
    return json({ error: 'AI_ERROR' }, 502);
  }
});
