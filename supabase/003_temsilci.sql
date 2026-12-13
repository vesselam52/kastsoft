-- KastSoft 3. şema dosyası: temsilci sistemi (başvurular, satışlar, seviyeler,
-- müşteri listesi, vitrin, sıralama). 002_yonetim.sql'den SONRA çalıştırılır.
-- Tekrar çalıştırmak güvenlidir.

-- ─── Profil: vitrin alanları (temsilci kendisi düzenler) ─────────────────────
alter table public.profiles add column if not exists rep_bio text check (length(rep_bio) <= 600);
alter table public.profiles add column if not exists rep_picks text[] not null default '{}';
alter table public.profiles add column if not exists avatar_url text check (length(avatar_url) <= 500);

-- ─── Temsilci ayarları ───────────────────────────────────────────────────────
insert into public.site_settings (key, value) values
  ('reps', '{"auto_level":true,"silver_at":20,"gold_at":50,"rate_bronze":10,"rate_silver":12.5,"rate_gold":15,
    "show_top":true,"show_earnings":true,"prize":{"tr":"Ayın 1. temsilcisine 1 yıllık Gold üyelik ve özel rozet!","en":"The #1 rep of the month wins 1 year of Gold and a special badge!"},
    "share_text":{"tr":"Bunu denemelisin 👇","en":"You should try this 👇"}}')
on conflict (key) do nothing;

create or replace function public.rep_setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value -> k from public.site_settings where key = 'reps'
$$;

-- ─── Başvurular ──────────────────────────────────────────────────────────────
create table if not exists public.rep_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  full_name text not null check (length(full_name) between 2 and 120),
  phone text check (length(phone) <= 40),
  city text check (length(city) <= 80),
  channels text check (length(channels) <= 1000),     -- sosyal medya hesapları / linkler
  audience text check (length(audience) <= 200),      -- takipçi / çevre büyüklüğü
  motivation text check (length(motivation) <= 2000),
  admin_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists rep_app_one_pending on public.rep_applications (user_id) where status = 'pending';
alter table public.rep_applications enable row level security;
drop policy if exists "başvuru: kendini gör" on public.rep_applications;
create policy "başvuru: kendini gör" on public.rep_applications for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "başvuru: gönder" on public.rep_applications;
create policy "başvuru: gönder" on public.rep_applications for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and admin_note is null
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'user' and not p.is_blocked and public.is_adult(p.birth_date)));
drop policy if exists "başvuru: yönetici" on public.rep_applications;
create policy "başvuru: yönetici" on public.rep_applications for all using (public.is_admin()) with check (public.is_admin());

-- Başvuruyu onayla: üye temsilci olur, kodu ve başlangıç komisyonu atanır.
create or replace function public.approve_rep_application(app uuid, code text, affiliate text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if code !~ '^[a-zA-Z0-9_-]{2,40}$' then raise exception 'BAD_CODE'; end if;
  select user_id into uid from public.rep_applications where id = app and status = 'pending';
  if uid is null then raise exception 'NOT_PENDING'; end if;
  update public.profiles set
    role = case when role = 'admin' then role else 'rep' end,
    ref_code = code,
    gumroad_affiliate_id = coalesce(nullif(affiliate, ''), gumroad_affiliate_id),
    rep_level = 'bronze',
    commission_rate = coalesce((public.rep_setting('rate_bronze'))::numeric, 10)
  where id = uid;
  update public.rep_applications set status = 'approved', decided_at = now() where id = app;
end $$;
grant execute on function public.approve_rep_application(uuid, text, text) to authenticated;

-- ─── Temsilci satışları (Gumroad Affiliates raporundan aylık girilir) ───────
create table if not exists public.rep_sales (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.profiles (id) on delete cascade,
  month date not null default date_trunc('month', now())::date,
  sales int not null default 0 check (sales >= 0),
  gold_subs int not null default 0 check (gold_subs >= 0),
  revenue numeric(12,2) not null default 0,
  commission numeric(12,2) not null default 0,
  currency text not null default 'USD',
  note text,
  created_at timestamptz not null default now(),
  unique (rep_id, month)
);
alter table public.rep_sales enable row level security;
drop policy if exists "satış: kendini gör" on public.rep_sales;
create policy "satış: kendini gör" on public.rep_sales for select using (rep_id = auth.uid() or public.is_admin());
drop policy if exists "satış: yönetici" on public.rep_sales;
create policy "satış: yönetici" on public.rep_sales for all using (public.is_admin()) with check (public.is_admin());

-- Toplam satışa göre seviye ve komisyonu güncelle (Bronz → Gümüş → Altın)
create or replace function public.recompute_rep_level(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  total int;
  lvl text;
begin
  if coalesce((public.rep_setting('auto_level'))::boolean, true) is false then return; end if;
  select coalesce(sum(sales + gold_subs), 0) into total from public.rep_sales where rep_id = rid;
  lvl := case
    when total >= coalesce((public.rep_setting('gold_at'))::int, 50) then 'gold'
    when total >= coalesce((public.rep_setting('silver_at'))::int, 20) then 'silver'
    else 'bronze' end;
  update public.profiles set rep_level = lvl,
    commission_rate = coalesce((public.rep_setting('rate_' || lvl))::numeric, 10)
  where id = rid and (rep_level is distinct from lvl or commission_rate is distinct from coalesce((public.rep_setting('rate_' || lvl))::numeric, 10));
end $$;

create or replace function public.rep_sales_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_rep_level(coalesce(new.rep_id, old.rep_id));
  return null;
end $$;
drop trigger if exists rep_sales_level on public.rep_sales;
create trigger rep_sales_level after insert or update or delete on public.rep_sales
  for each row execute function public.rep_sales_changed();

-- ─── Mini CRM: temsilcinin kendi müşteri listesi ────────────────────────────
create table if not exists public.rep_customers (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  contact text check (length(contact) <= 200),
  status text not null default 'lead' check (status in ('lead', 'customer', 'gold', 'lost')),
  products text[] not null default '{}',
  note text check (length(note) <= 2000),
  next_follow_up date,
  gold_until date,
  created_at timestamptz not null default now()
);
alter table public.rep_customers enable row level security;
drop policy if exists "crm: sahibi" on public.rep_customers;
create policy "crm: sahibi" on public.rep_customers for all
  using (rep_id = auth.uid()) with check (rep_id = auth.uid() and exists (select 1 from public.profiles where id = auth.uid() and role in ('rep', 'admin')));
drop policy if exists "crm: yönetici görür" on public.rep_customers;
create policy "crm: yönetici görür" on public.rep_customers for select using (public.is_admin());

-- ─── Herkese açık temsilci vitrini ───────────────────────────────────────────
create or replace function public.rep_public(u text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('username', username, 'display_name', coalesce(display_name, username), 'bio', rep_bio,
    'avatar_url', avatar_url, 'level', rep_level, 'verified', is_verified, 'picks', rep_picks, 'ref_code', ref_code)
  from public.profiles where lower(username) = lower(u) and role in ('rep', 'admin') and ref_code is not null and not is_blocked
$$;
grant execute on function public.rep_public(text) to anon, authenticated;

-- ─── Aylık sıralama ──────────────────────────────────────────────────────────
create or replace function public.top_reps(lim int default 10, m date default null) returns table (
  username text, display_name text, avatar_url text, level text, verified boolean, sales int, commission numeric, currency text
) language sql stable security definer set search_path = public as $$
  select p.username, coalesce(p.display_name, p.username), p.avatar_url, p.rep_level, p.is_verified,
         (s.sales + s.gold_subs)::int,
         case when coalesce((public.rep_setting('show_earnings'))::boolean, true) then s.commission else null end,
         s.currency
  from public.rep_sales s join public.profiles p on p.id = s.rep_id
  where s.month = coalesce(m, date_trunc('month', now())::date) and p.role in ('rep', 'admin') and not p.is_blocked
    and (s.sales + s.gold_subs) > 0
  order by s.commission desc, s.sales desc
  limit least(greatest(lim, 1), 50)
$$;
grant execute on function public.top_reps(int, date) to anon, authenticated;

-- ─── Temsilci paneli verisi (yalnızca kendi bilgileri) ───────────────────────
create or replace function public.rep_dashboard() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
  rk int;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role not in ('rep', 'admin') then raise exception 'FORBIDDEN'; end if;
  select r into rk from (
    select rep_id, rank() over (order by commission desc, sales desc) r from public.rep_sales
    where month = date_trunc('month', now())::date and (sales + gold_subs) > 0) x where rep_id = me.id;
  return json_build_object(
    'profile', json_build_object('username', me.username, 'display_name', me.display_name, 'ref_code', me.ref_code,
       'affiliate', me.gumroad_affiliate_id is not null, 'level', me.rep_level, 'rate', me.commission_rate,
       'bio', me.rep_bio, 'picks', me.rep_picks, 'avatar_url', me.avatar_url),
    'levels', (select value from public.site_settings where key = 'reps'),
    'rank', rk,
    'total_sales', (select coalesce(sum(sales + gold_subs), 0) from public.rep_sales where rep_id = me.id),
    'sales', (select coalesce(json_agg(s order by s.month desc), '[]') from (
        select month, sales, gold_subs, revenue, commission, currency from public.rep_sales where rep_id = me.id) s),
    'clicks_30d', (select count(*) from public.page_views where ref = me.ref_code and at > now() - interval '30 days'),
    'clicks_daily', (select coalesce(json_agg(x order by d), '[]') from (
        select date_trunc('day', at)::date d, count(*) n from public.page_views
        where ref = me.ref_code and at > now() - interval '30 days' group by 1) x),
    'top_pages', (select coalesce(json_agg(x), '[]') from (
        select path, count(*) n from public.page_views where ref = me.ref_code and at > now() - interval '30 days'
        group by path order by n desc limit 8) x),
    'news', (select coalesce(json_agg(n order by n.created_at desc), '[]') from (
        select title, body, created_at from public.rep_announcements where active order by created_at desc limit 10) n)
  );
end $$;
grant execute on function public.rep_dashboard() to authenticated;

-- ─── Temsilci eğitim sayfası (panelden düzenlenir) ───────────────────────────
insert into public.pages (slug, title, body, in_footer, sort) values
('temsilci-rehberi', '{"tr":"Temsilci rehberi","en":"Rep guide"}', $j${"tr":"## Nasıl kazanırsın?\nSenin linkinle gelen biri 30 gün içinde bir ürün alırsa satışın komisyonu sana yazılır. Gold üyeliklerden de kazanırsın.\n\n## İpuçları\n- Linkini rastgele değil, ürüne ihtiyacı olan kişilere gönder. Bir kafe sahibine Adisyon, bir YouTuber'a KAST gibi.\n- Ürünü kendin dene, kendi cümlelerinle anlat. Ekran görüntüsü ve video çok işe yarar.\n- Müşteri listene ekle, takip tarihi koy. Çoğu satış ikinci veya üçüncü konuşmada olur.\n- Ücretsiz deneme sürümü olan ürünlerle başla, karar vermek kolaylaşır.\n- Spam yapma; aynı kişiye defalarca mesaj atmak hem satışı hem KastSoft'un adını bozar.\n\n## Seviyeler\nBronz ile başlarsın. Toplam satışın arttıkça Gümüş ve Altın seviyeye çıkar, komisyonun yükselir.\n\n## Kurallar\n- Yanlış veya abartılı vaatte bulunma.\n- Kendi linkinle kendin alışveriş yapıp komisyon almaya çalışma.\n- Topluluk kurallarına uy.","en":"## How you earn\nIf someone who came through your link buys within 30 days, the commission is yours. You also earn from Gold memberships.\n\n## Tips\n- Send your link to people who need the product, not at random: Adisyon to a cafe owner, KAST to a YouTuber.\n- Try the product yourself and explain it in your own words. Screenshots and videos help a lot.\n- Add people to your customer list with a follow-up date. Most sales happen in the second or third conversation.\n- Start with products that have a free trial; it makes the decision easier.\n- Do not spam; messaging the same person again and again hurts both the sale and KastSoft's name.\n\n## Levels\nYou start at Bronze. As your total sales grow you move up to Silver and Gold and your commission rises.\n\n## Rules\n- No false or exaggerated promises.\n- Do not buy through your own link to earn commission.\n- Follow the community rules."}$j$::jsonb, false, 50)
on conflict (slug) do nothing;

-- ─── İşlem kayıtları ─────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['rep_applications','rep_sales'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_change()', t || '_audit', t);
  end loop;
end $$;

-- İstatistik özetine bekleyen başvuru sayısını ekle
create or replace function public.admin_pending_apps() returns int
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then (select count(*)::int from public.rep_applications where status = 'pending') else 0 end
$$;
grant execute on function public.admin_pending_apps() to authenticated;
