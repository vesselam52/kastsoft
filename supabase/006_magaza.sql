-- KastSoft · 6. adım: Mağaza (satın alımlar/Kütüphanem, yorum-puan, favoriler, Gold üyelik, en çok satanlar)
-- Supabase SQL Editor'de bir kez çalıştırılır (tekrar çalıştırmak güvenlidir). 004_gumroad.sql'den sonra.

-- ─── Satın alımlar (Gumroad bildiriminden ve rapordan) ───────────────────────
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  sale_id text unique not null,
  email text,                          -- alıcının Gumroad e-postası (küçük harf)
  product_slug text,                   -- sitedeki ürün (eşleşirse)
  product_permalink text,
  product_name text,
  price numeric(12,2) not null default 0,
  license_key text,
  is_sub boolean not null default false,
  recurrence text,
  refunded boolean not null default false,
  source text not null default 'ping',
  purchased_at timestamptz not null default now()
);
create index if not exists purchases_email on public.purchases (lower(email));
create index if not exists purchases_slug on public.purchases (product_slug);
alter table public.purchases enable row level security;
drop policy if exists "alım: kendi" on public.purchases;
create policy "alım: kendi" on public.purchases for select using (lower(email) = lower(auth.jwt() ->> 'email'));
drop policy if exists "alım: yönetici" on public.purchases;
create policy "alım: yönetici" on public.purchases for all using (public.is_admin()) with check (public.is_admin());

-- Gumroad ürün kısa adı → sitedeki ürün
create or replace function public.product_by_permalink(pl text, short_id text default null) returns text
language sql stable security definer set search_path = public as $$
  select slug from public.products
  where coalesce(pl, '') <> '' and gumroad_url ~* ('/l/' || regexp_replace(pl, '[^A-Za-z0-9_-]', '', 'g') || '([/?#]|$)')
     or coalesce(short_id, '') <> '' and gumroad_url ~* ('/l/' || regexp_replace(short_id, '[^A-Za-z0-9_-]', '', 'g') || '([/?#]|$)')
  limit 1
$$;

-- ─── Gold ayarı (gizli kısmı: Gold üyelere özel indirim kodu) ────────────────
insert into public.site_settings (key, value) values ('gold', jsonb_build_object(
  'enabled', true, 'gumroad_url', '', 'monthly_price', '', 'yearly_price', '',
  'title', jsonb_build_object('tr', 'KastSoft Gold', 'en', 'KastSoft Gold'),
  'text', jsonb_build_object('tr', 'Daha fazlasını isteyenler için: Gold''a dahil ürünler, indirimler, erken erişim ve özel rozet.', 'en', 'For those who want more: Gold-included products, discounts, early access and a special badge.'),
  'benefits', jsonb_build_object(
    'tr', E'Gold''a dahil ürünler ücretsiz\nDiğer ürünlerde Gold indirimi\nYeni ürünlere erken erişim ve beta testleri\nGold rozeti ve doğrulanmış profil\nGold''a özel canlı yayın ve etkinlikler\nTanış bölümünde öne çıkma',
    'en', E'Gold-included products for free\nGold discount on other products\nEarly access to new products and betas\nGold badge and verified profile\nGold-only live streams and events\nStand out in Meet')
)) on conflict (key) do nothing;

create table if not exists public.private_settings (key text primary key, value jsonb not null default '{}');
alter table public.private_settings enable row level security;
drop policy if exists "gizli ayar: yönetici" on public.private_settings;
create policy "gizli ayar: yönetici" on public.private_settings for all using (public.is_admin()) with check (public.is_admin());
insert into public.private_settings (key, value) values ('gold', '{"free_code": "", "discount_code": "", "discount_percent": 0}') on conflict do nothing;

-- Gold üyeye özel kodlar (sadece Gold süresi devam edenlere)
create or replace function public.gold_perks() returns json
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.profiles where id = auth.uid() and (gold_until > now() or role = 'admin'))
    then (select value::json from public.private_settings where key = 'gold') else null end
$$;
grant execute on function public.gold_perks() to authenticated;

-- Gold aboneliği bildirimi gelince süre uzat
create or replace function public.apply_gold(buyer text, rec text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid; ext interval := case when rec ilike '%year%' then interval '1 year' + interval '3 days'
  when rec ilike '%quarter%' then interval '3 months' + interval '3 days' else interval '1 month' + interval '3 days' end;
begin
  if coalesce(buyer, '') = '' then return; end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(buyer) limit 1;
  if uid is null then return; end if;
  update public.profiles set gold_until = greatest(coalesce(gold_until, now()), now()) + ext where id = uid;
end $$;

create or replace function public.is_gold_product(pl text, short_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value->>'gumroad_url' from public.site_settings where key = 'gold'), '') <> ''
    and ((coalesce(pl, '') <> '' and (select value->>'gumroad_url' from public.site_settings where key = 'gold') ~* ('/l/' || regexp_replace(pl, '[^A-Za-z0-9_-]', '', 'g') || '([/?#]|$)'))
      or (coalesce(short_id, '') <> '' and (select value->>'gumroad_url' from public.site_settings where key = 'gold') ~* ('/l/' || regexp_replace(short_id, '[^A-Za-z0-9_-]', '', 'g') || '([/?#]|$)')))
$$;

-- ─── Gumroad Ping: satın alımı ve Gold'u da kaydeden sürüm ────────────────────
create or replace function public.gumroad_ingest(k text, p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  cfg public.gumroad_config;
  ev_kind text;
  refc text;
  aff text;
  m record;
  ts timestamptz;
  n int;
  gold boolean;
begin
  select * into cfg from public.gumroad_config where id = 1;
  if k is null or k <> cfg.ping_key then return 'bad key'; end if;
  ev_kind := case coalesce(p->>'resource_name', 'sale') when 'sale' then 'sale' when 'refund' then 'refund' else null end;
  if ev_kind is null then
    update public.gumroad_config set last_ping_at = now(), last_ping_note = 'ignored: ' || (p->>'resource_name') where id = 1;
    return 'ignored';
  end if;
  if coalesce(p->>'test', 'false') = 'true' then
    update public.gumroad_config set last_ping_at = now(), last_ping_note = 'test: ' || coalesce(p->>'product_name', '') where id = 1;
    return 'test ok';
  end if;
  refc := coalesce(nullif(p->>'url_params[ks_ref]', ''), nullif(p #>> '{url_params,ks_ref}', ''), nullif(p->>'url_params[ref]', ''));
  aff := nullif(lower(p->>'affiliate'), '');
  select * into m from public.match_rep(refc, aff);
  begin ts := (p->>'sale_timestamp')::timestamptz; exception when others then ts := now(); end;
  insert into public.rep_sale_events (sale_id, kind, source, rep_id, matched_by, affiliate, ref, month, sold_at, product,
    is_sub, is_renewal, revenue, commission, currency, country)
  values (p->>'sale_id', ev_kind, 'ping', m.rid, m.how, aff, refc, date_trunc('month', coalesce(ts, now()))::date, ts, p->>'product_name',
    coalesce(p->>'subscription_id', '') <> '' or coalesce(p->>'recurrence', '') <> '',
    coalesce(p->>'is_recurring_charge', 'false') = 'true',
    coalesce(nullif(p->>'price', '')::numeric, 0) / 100,
    coalesce(nullif(p->>'affiliate_credit_amount_cents', '')::numeric, 0) / 100,
    'USD', p->>'ip_country')
  on conflict (sale_id, kind) do nothing;
  get diagnostics n = row_count;

  -- Satın alım (Kütüphanem) ve Gold
  if ev_kind = 'sale' then
    insert into public.purchases (sale_id, email, product_slug, product_permalink, product_name, price, license_key, is_sub, recurrence, source, purchased_at)
    values (p->>'sale_id', lower(nullif(p->>'email', '')), public.product_by_permalink(p->>'product_permalink', p->>'short_product_id'),
      coalesce(nullif(p->>'product_permalink', ''), p->>'short_product_id'), p->>'product_name',
      coalesce(nullif(p->>'price', '')::numeric, 0) / 100, nullif(p->>'license_key', ''),
      coalesce(p->>'subscription_id', '') <> '', nullif(p->>'recurrence', ''), 'ping', coalesce(ts, now()))
    on conflict (sale_id) do nothing;
    gold := public.is_gold_product(p->>'product_permalink', p->>'short_product_id');
    if gold and n > 0 then perform public.apply_gold(p->>'email', p->>'recurrence'); end if;
  else
    update public.purchases set refunded = true where sale_id = p->>'sale_id';
  end if;

  update public.gumroad_config set last_ping_at = now(),
    last_ping_note = ev_kind || ': ' || coalesce(p->>'product_name', '') || case when m.rid is null then '' else ' → ' || m.how end where id = 1;
  return case when n = 0 then 'duplicate' else 'ok' end;
end $$;
grant execute on function public.gumroad_ingest(text, jsonb) to anon, service_role;

-- Rapor yüklemede de satın alımları kaydet (rows[].email, rows[].permalink varsa)
create or replace function public.gumroad_import_purchases(rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0; c int; ts timestamptz;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    continue when coalesce(r->>'sale_id', '') = '' or coalesce(r->>'email', '') = '';
    begin ts := (r->>'date')::timestamptz; exception when others then ts := null; end;
    insert into public.purchases (sale_id, email, product_slug, product_permalink, product_name, price, license_key, is_sub, refunded, source, purchased_at)
    values (r->>'sale_id', lower(r->>'email'),
      coalesce(public.product_by_permalink(r->>'permalink'), (select slug from public.products where lower(title->>'en') = lower(r->>'product') or lower(title->>'tr') = lower(r->>'product') limit 1)),
      nullif(r->>'permalink', ''), r->>'product', coalesce((r->>'price')::numeric, 0), nullif(r->>'license_key', ''),
      coalesce((r->>'is_sub')::boolean, false), coalesce((r->>'refunded')::boolean, false), 'csv', coalesce(ts, now()))
    on conflict (sale_id) do update set refunded = excluded.refunded or public.purchases.refunded;
    get diagnostics c = row_count; n := n + c;
  end loop;
  return n;
end $$;
grant execute on function public.gumroad_import_purchases(jsonb) to authenticated;

-- Ürün eşleşmesi sonradan değişirse (ör. ürünün Gumroad linki girildi) eski alımları bağla
create or replace function public.relink_purchases() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.purchases set product_slug = public.product_by_permalink(product_permalink)
    where product_slug is null and product_permalink is not null and public.product_by_permalink(product_permalink) is not null;
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.relink_purchases() to authenticated;

-- ─── Yorum ve puan (sadece satın alanlar) ────────────────────────────────────
create or replace function public.has_purchased(slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.purchases where product_slug = slug and not refunded
    and lower(email) = lower(auth.jwt() ->> 'email')) or public.is_admin()
$$;
grant execute on function public.has_purchased(text) to authenticated;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_slug text not null,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  body text check (length(body) <= 2000),
  hidden boolean not null default false,
  reply text check (length(reply) <= 2000),     -- ertekin'in cevabı
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_slug, user_id)
);
alter table public.reviews enable row level security;
drop policy if exists "yorum: herkes görür" on public.reviews;
create policy "yorum: herkes görür" on public.reviews for select using (not hidden or user_id = auth.uid() or public.is_admin());
drop policy if exists "yorum: alan yazar" on public.reviews;
create policy "yorum: alan yazar" on public.reviews for insert with check (user_id = auth.uid() and public.has_purchased(product_slug)
  and exists (select 1 from public.profiles where id = auth.uid() and not is_blocked));
drop policy if exists "yorum: kendi düzenler" on public.reviews;
create policy "yorum: kendi düzenler" on public.reviews for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "yorum: kendi siler" on public.reviews;
create policy "yorum: kendi siler" on public.reviews for delete using (user_id = auth.uid() or public.is_admin());

-- Kullanıcı gizleme/cevap alanlarını değiştiremez
create or replace function public.guard_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then new.updated_at := now(); return new; end if;
  if tg_op = 'UPDATE' and (new.hidden is distinct from old.hidden or new.reply is distinct from old.reply
     or new.product_slug is distinct from old.product_slug or new.user_id is distinct from old.user_id) then raise exception 'FORBIDDEN'; end if;
  if tg_op = 'INSERT' then new.hidden := false; new.reply := null; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists reviews_guard on public.reviews;
create trigger reviews_guard before insert or update on public.reviews for each row execute function public.guard_review();

-- Ürün yorumları (ad ile)
create or replace function public.product_reviews(slug text) returns table (
  id uuid, rating int, body text, reply text, created_at timestamptz, username text, display_name text, verified boolean, gold boolean, mine boolean
) language sql stable security definer set search_path = public as $$
  select r.id, r.rating, r.body, r.reply, r.created_at, p.username, coalesce(p.display_name, p.username), p.is_verified,
    coalesce(p.gold_until > now(), false), r.user_id = auth.uid()
  from public.reviews r join public.profiles p on p.id = r.user_id
  where r.product_slug = slug and not r.hidden order by r.created_at desc limit 200
$$;
grant execute on function public.product_reviews(text) to anon, authenticated;

-- Tüm ürünler için puan ortalaması ve satış sayısı (en çok satanlar)
create or replace function public.product_stats() returns table (slug text, rating numeric, reviews int, sold int)
language sql stable security definer set search_path = public as $$
  select pr.slug,
    (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.product_slug = pr.slug and not r.hidden),
    (select count(*)::int from public.reviews r where r.product_slug = pr.slug and not r.hidden),
    (select count(*)::int from public.purchases u where u.product_slug = pr.slug and not u.refunded)
  from public.products pr where pr.published
$$;
grant execute on function public.product_stats() to anon, authenticated;

-- ─── Favoriler / istek listesi ───────────────────────────────────────────────
create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  product_slug text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, product_slug)
);
alter table public.favorites enable row level security;
drop policy if exists "favori: kendi" on public.favorites;
create policy "favori: kendi" on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Denetim kayıtları
drop trigger if exists audit_reviews on public.reviews;
create trigger audit_reviews after update or delete on public.reviews for each row execute function public.log_change();
drop trigger if exists audit_private_settings on public.private_settings;
create trigger audit_private_settings after insert or update or delete on public.private_settings for each row execute function public.log_change();
