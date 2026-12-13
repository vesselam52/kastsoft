-- KastSoft 2. şema dosyası: yönetim paneli (site ayarları, kategoriler, sayfalar,
-- kampanyalar, paketler, indirim kodları, jeton paketleri, çeviriler, duyurular,
-- ziyaret istatistikleri, işlem kayıtları).
-- schema.sql'den SONRA çalıştırılır. Tekrar çalıştırmak güvenlidir.

-- ─── Ortak: yönetici yazar, herkes okur ──────────────────────────────────────
create or replace function public._admin_table(t regclass, public_read text default 'true') returns void
language plpgsql as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format('drop policy if exists "okuma" on %s', t);
  execute format('create policy "okuma" on %s for select using (%s or public.is_admin())', t, public_read);
  execute format('drop policy if exists "yönetici" on %s', t);
  execute format('create policy "yönetici" on %s for all using (public.is_admin()) with check (public.is_admin())', t);
end $$;

-- ─── İşlem kayıtları (kim neyi ne zaman değiştirdi) ──────────────────────────
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_name text,
  table_name text not null,
  action text not null,
  row_key text,
  data jsonb
);
alter table public.audit_log enable row level security;
drop policy if exists "kayıt: yönetici görür" on public.audit_log;
create policy "kayıt: yönetici görür" on public.audit_log for select using (public.is_admin());

create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  k text := coalesce(r ->> 'slug', r ->> 'key', r ->> 'code', r ->> 'username', r ->> 'id');
begin
  insert into public.audit_log (actor, actor_name, table_name, action, row_key, data)
  values (auth.uid(), (select username from public.profiles where id = auth.uid()), tg_table_name, lower(tg_op), k,
          case when tg_op = 'DELETE' then r else null end);
  return null;
end $$;

-- ─── Site ayarları ───────────────────────────────────────────────────────────
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
select public._admin_table('public.site_settings');
drop trigger if exists site_settings_touch on public.site_settings;
create trigger site_settings_touch before update on public.site_settings for each row execute function public.touch_updated_at();

insert into public.site_settings (key, value) values
  ('general', '{"site_name":"KastSoft","contact_email":"","whatsapp":"","instagram":"","youtube":"","tiktok":"","x":"","telegram":"","accent":"#ff5b45"}'),
  ('announcement', '{"enabled":false,"text":{"tr":"","en":""},"link":"","color":"#ff5b45"}'),
  ('home', '{"hero_kicker":{"tr":"","en":""},"hero_title":{"tr":"","en":""},"hero_text":{"tr":"","en":""},"show_campaign":true,"show_featured":true,"show_app":true,"show_categories":true,"show_why":true,"show_reps":true}'),
  ('features', '{"maintenance":false,"meet":true,"reps":true,"app_banner":true,"gold":false,"tokens":false,"token_cashout":false,"live_sales":false,"ai_assistant":false}')
on conflict (key) do nothing;

-- ─── Kategoriler ─────────────────────────────────────────────────────────────
create table if not exists public.categories (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name jsonb not null default '{}',
  icon text not null default '🧩',
  sort int not null default 100,
  visible boolean not null default true
);
select public._admin_table('public.categories');
insert into public.categories (slug, name, icon, sort) values
  ('desktop', '{"tr":"Masaüstü","en":"Desktop"}', '🖥️', 1),
  ('mobile',  '{"tr":"Mobil","en":"Mobile"}', '📱', 2),
  ('game',    '{"tr":"Oyun","en":"Games"}', '🎮', 3),
  ('web',     '{"tr":"Web","en":"Web"}', '🌐', 4),
  ('other',   '{"tr":"Diğer","en":"Other"}', '🧩', 5)
on conflict (slug) do nothing;

-- Ürün kategorisi artık sabit liste değil, kategoriler tablosundan gelir.
alter table public.products drop constraint if exists products_category_check;
alter table public.products drop constraint if exists products_category_fkey;
alter table public.products add constraint products_category_fkey
  foreign key (category) references public.categories (slug) on update cascade;

-- ─── Sayfalar (yasal metinler, hakkımızda vb.) ──────────────────────────────
create table if not exists public.pages (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,60}$'),
  title jsonb not null default '{}',
  body jsonb not null default '{}',
  published boolean not null default true,
  in_footer boolean not null default true,
  sort int not null default 100,
  updated_at timestamptz not null default now()
);
select public._admin_table('public.pages', 'published');
drop trigger if exists pages_touch on public.pages;
create trigger pages_touch before update on public.pages for each row execute function public.touch_updated_at();

-- ─── Kampanyalar (geri sayımlı) ──────────────────────────────────────────────
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  title jsonb not null default '{}',
  text jsonb not null default '{}',
  badge text,                         -- ör. "%30"
  link text,
  product_slugs text[] not null default '{}',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now()
);
select public._admin_table('public.campaigns', 'active');

-- ─── Paket ürünler ("3 al %30 indirim") ──────────────────────────────────────
create table if not exists public.bundles (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,80}$'),
  title jsonb not null default '{}',
  description jsonb not null default '{}',
  product_slugs text[] not null default '{}',
  price numeric(10,2) not null default 0,
  old_price numeric(10,2),
  currency text not null default 'USD',
  gumroad_url text not null default '',
  cover_url text,
  published boolean not null default false,
  sort int not null default 100,
  created_at timestamptz not null default now()
);
select public._admin_table('public.bundles', 'published');

-- ─── İndirim kodları (Gumroad "offer code" ile eşleşir) ─────────────────────
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-Za-z0-9_-]{2,40}$'),
  note text,
  percent int check (percent between 1 and 100),
  product_slugs text[] not null default '{}',   -- boşsa tüm ürünler
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  show_on_site boolean not null default false,    -- sitede gösterilsin mi
  created_at timestamptz not null default now()
);
select public._admin_table('public.coupons', 'active and show_on_site');

-- ─── Jeton paketleri (jeton sistemi açılınca kullanılır) ────────────────────
create table if not exists public.token_packages (
  id uuid primary key default gen_random_uuid(),
  name jsonb not null default '{}',
  tokens int not null check (tokens > 0),
  bonus int not null default 0,
  price numeric(10,2) not null default 0,
  currency text not null default 'USD',
  gumroad_url text not null default '',
  active boolean not null default false,
  sort int not null default 100
);
select public._admin_table('public.token_packages', 'active');

-- ─── Temsilcilere duyurular ──────────────────────────────────────────────────
create table if not exists public.rep_announcements (
  id uuid primary key default gen_random_uuid(),
  title jsonb not null default '{}',
  body jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
select public._admin_table('public.rep_announcements',
  'active and exists (select 1 from public.profiles where id = auth.uid() and role in (''rep'',''admin''))');

-- ─── Çeviri metni değişiklikleri ─────────────────────────────────────────────
create table if not exists public.i18n_overrides (
  lang text not null check (lang ~ '^[a-z]{2}$'),
  key text not null,
  value text not null,
  primary key (lang, key)
);
select public._admin_table('public.i18n_overrides');

-- ─── Ziyaret istatistikleri (kişisel veri tutulmaz) ─────────────────────────
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  path text not null check (length(path) <= 200),
  lang text check (length(lang) <= 5),
  ref text check (length(ref) <= 60),
  mobile boolean
);
create index if not exists page_views_at on public.page_views (at);
alter table public.page_views enable row level security;
drop policy if exists "ziyaret: herkes ekler" on public.page_views;
create policy "ziyaret: herkes ekler" on public.page_views for insert to anon, authenticated with check (true);
drop policy if exists "ziyaret: yönetici görür" on public.page_views;
create policy "ziyaret: yönetici görür" on public.page_views for select using (public.is_admin());
grant insert on public.page_views to anon, authenticated;

-- ─── Yönetici için üye listesi (e-posta ve son giriş dahil) ─────────────────
create or replace function public.admin_users() returns table (
  id uuid, email text, username text, display_name text, role text, ref_code text,
  gumroad_affiliate_id text, rep_level text, commission_rate numeric, is_blocked boolean,
  is_verified boolean, gold_until timestamptz, birth_date date, created_at timestamptz, last_sign_in_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select p.id, u.email::text, p.username, p.display_name, p.role, p.ref_code, p.gumroad_affiliate_id,
    p.rep_level, p.commission_rate, p.is_blocked, p.is_verified, p.gold_until, p.birth_date, p.created_at, u.last_sign_in_at
  from public.profiles p join auth.users u on u.id = p.id order by p.created_at desc;
end $$;
grant execute on function public.admin_users() to authenticated;

-- ─── Genişletilmiş özet ──────────────────────────────────────────────────────
create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return json_build_object(
    'products', (select count(*) from public.products),
    'published', (select count(*) from public.products where published),
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'reps', (select count(*) from public.profiles where role = 'rep'),
    'gold', (select count(*) from public.profiles where gold_until > now()),
    'views_today', (select count(*) from public.page_views where at > date_trunc('day', now())),
    'views_7d', (select count(*) from public.page_views where at > now() - interval '7 days'),
    'views_30d', (select count(*) from public.page_views where at > now() - interval '30 days'),
    'mobile_30d', (select count(*) from public.page_views where at > now() - interval '30 days' and mobile),
    'campaigns', (select count(*) from public.campaigns where active and (ends_at is null or ends_at > now())),
    'top_pages', (select coalesce(json_agg(x), '[]') from (
        select path, count(*) n from public.page_views where at > now() - interval '30 days'
        group by path order by n desc limit 10) x),
    'top_refs', (select coalesce(json_agg(x), '[]') from (
        select ref, count(*) n from public.page_views where at > now() - interval '30 days' and ref is not null
        group by ref order by n desc limit 10) x),
    'daily', (select coalesce(json_agg(x order by d), '[]') from (
        select date_trunc('day', at)::date d, count(*) n from public.page_views
        where at > now() - interval '14 days' group by 1) x)
  );
end $$;
grant execute on function public.admin_stats() to authenticated;

-- ─── İşlem kaydı tetikleyicileri ─────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['products','profiles','site_settings','categories','pages','campaigns','bundles',
                           'coupons','token_packages','rep_announcements','i18n_overrides'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_change()', t || '_audit', t);
  end loop;
end $$;
-- Ayarlar çok sık kaydedilmez ama çeviri ve profil kayıtları çoğalabilir; 1 yıldan eski kayıtları temizle:
--   delete from public.audit_log where at < now() - interval '1 year';

-- ─── Başlangıç sayfaları (taslak metinler; panelden düzenlenir) ─────────────
insert into public.pages (slug, title, body, sort) values
('terms', '{"tr":"Kullanım şartları","en":"Terms of use"}', $j${"tr":"KastSoft'u kullanarak bu şartları kabul etmiş olursun.\n\n## Üyelik\n- Siteye yalnızca 18 yaşını doldurmuş kişiler üye olabilir.\n- Hesabının güvenliğinden sen sorumlusun; bilgilerini kimseyle paylaşma.\n- Sahte hesap açmak, başkasının yerine geçmek yasaktır.\n\n## Satın alma\n- Sitedeki ürünlerin tamamı KastSoft'a aittir ve ödemeler Gumroad üzerinden yapılır.\n- İade ve fatura işlemleri Gumroad'ın kurallarına ve ürün sayfasındaki koşullara göre yürür.\n- Lisanslar kişiseldir; izinsiz kopyalanamaz, paylaşılamaz veya yeniden satılamaz.\n\n## Topluluk\n- Topluluk kurallarına uymayan içerikler kaldırılır, hesaplar kapatılabilir.\n- Kullanıcılar sitede kendi ürünlerini satamaz.\n\n## Değişiklikler\nBu şartlar zaman zaman güncellenebilir. Önemli değişiklikler sitede duyurulur.","en":"By using KastSoft you agree to these terms.\n\n## Membership\n- Only people aged 18 or over may sign up.\n- You are responsible for keeping your account secure.\n- Fake accounts and impersonation are not allowed.\n\n## Purchases\n- All products on the site belong to KastSoft and payments are handled by Gumroad.\n- Refunds and invoices follow Gumroad's rules and the conditions on each product page.\n- Licenses are personal and may not be copied, shared or resold without permission.\n\n## Community\n- Content that breaks the community rules is removed and accounts may be closed.\n- Users may not sell their own products on the site.\n\n## Changes\nThese terms may be updated from time to time. Important changes are announced on the site."}$j$::jsonb, 1),
('kvkk', '{"tr":"KVKK aydınlatma metni","en":"Personal data notice (KVKK)"}', $j${"tr":"6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında, veri sorumlusu sıfatıyla KastSoft olarak kişisel verilerini nasıl işlediğimizi açıklıyoruz.\n\n## Hangi verileri işliyoruz?\n- Kimlik ve iletişim: kullanıcı adı, görünen ad, e-posta adresi.\n- Yaş doğrulaması için doğum tarihi.\n- Kullanım bilgileri: giriş zamanları, site içi tercihler (dil vb.).\n- Temsilci isen: Gumroad ortaklık kimliğin ve satış performansın.\n\n## Neden işliyoruz?\n- Üyelik hesabını oluşturmak ve yönetmek,\n- 18 yaş sınırını uygulamak,\n- Güvenliği sağlamak ve kötüye kullanımı önlemek,\n- Temsilci komisyonlarını takip etmek.\n\n## Kimlerle paylaşıyoruz?\nVerilerin; altyapı hizmeti aldığımız Supabase (veritabanı ve giriş), Google (Google ile giriş seçersen) ve Gumroad (satın alma) ile, yalnızca hizmetin gerektirdiği ölçüde paylaşılır. Bu hizmetlerin sunucuları yurt dışında olabilir.\n\n## Hakların\nKVKK'nın 11. maddesi uyarınca verilerinin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme, itiraz etme haklarına sahipsin. Taleplerini sitedeki iletişim adresinden bize iletebilirsin.","en":"This notice explains how KastSoft, as data controller, processes your personal data under Turkish Law No. 6698 (KVKK).\n\n## What we process\n- Identity and contact: username, display name, email address.\n- Date of birth, to verify you are 18 or over.\n- Usage data: sign-in times and on-site preferences such as language.\n- If you are a rep: your Gumroad affiliate ID and sales performance.\n\n## Why\n- To create and manage your account,\n- To enforce the 18+ age limit,\n- To keep the site secure and prevent abuse,\n- To track rep commissions.\n\n## Who we share it with\nYour data is shared only as far as needed with Supabase (database and sign-in), Google (if you sign in with Google) and Gumroad (purchases). Their servers may be outside Turkey.\n\n## Your rights\nUnder Article 11 of KVKK you may ask whether your data is processed, ask for it to be corrected or deleted, and object to processing. Contact us using the address on the site."}$j$::jsonb, 2),
('cookies', '{"tr":"Çerez politikası","en":"Cookie policy"}', $j${"tr":"KastSoft reklam veya takip çerezi kullanmaz.\n\n## Kullandıklarımız\n- Oturum bilgisi: giriş yaptığında seni hatırlamak için tarayıcında saklanır.\n- Dil tercihi: seçtiğin dili hatırlamak için.\n- Temsilci kodu: bir temsilcinin linkiyle geldiysen 30 gün boyunca saklanır, böylece temsilci komisyonunu alır.\n- Uygulama dosyaları: siteyi telefona kurduysan hızlı açılması için sayfaların bir kopyası saklanır.\n\nZiyaret istatistiklerinde kişisel bilgi tutulmaz; sadece hangi sayfanın kaç kez açıldığı sayılır.\n\nBu bilgileri tarayıcı ayarlarından istediğin zaman silebilirsin.","en":"KastSoft does not use advertising or tracking cookies.\n\n## What we store\n- Session: to keep you signed in.\n- Language: to remember the language you picked.\n- Rep code: if you arrived through a rep's link it is kept for 30 days so the rep gets their commission.\n- App files: if you installed the site on your phone, a copy of pages is stored so it opens fast.\n\nVisit statistics contain no personal data; we only count how often each page is opened.\n\nYou can clear this data any time in your browser settings."}$j$::jsonb, 3),
('community', '{"tr":"Topluluk kuralları","en":"Community rules"}', $j${"tr":"KastSoft herkesin rahat ettiği bir yer olsun diye bu kurallara uyuyoruz.\n\n- Saygılı ol. Hakaret, taciz, nefret söylemi ve tehdit yasaktır.\n- 18 yaş altı kimse sitede bulunamaz. Reşit olmayanlara dair her türlü içerik kesinlikle yasaktır.\n- Müstehcen, şiddet içeren veya yasa dışı içerik paylaşma.\n- Başkalarının kişisel bilgilerini izinsiz paylaşma.\n- Spam, dolandırıcılık ve sahte hesaplar yasaktır.\n- Para, ödeme veya hesap bilgisi isteyen kişilere karşı dikkatli ol ve onları şikayet et.\n- Sitede kendi ürününü satmaya veya başka sitelere yönlendirerek satış yapmaya çalışma.\n\nKurallara uymayan içerikleri \"Şikayet et\" ile bildirebilir, kişileri engelleyebilirsin. Kuralları çiğneyen hesaplar uyarılır veya kapatılır.","en":"We follow these rules so KastSoft stays a good place for everyone.\n\n- Be respectful. Insults, harassment, hate speech and threats are not allowed.\n- Nobody under 18 may be on the site. Any content involving minors is strictly forbidden.\n- Do not share sexual, violent or illegal content.\n- Do not share other people's personal information without permission.\n- Spam, scams and fake accounts are not allowed.\n- Be careful with anyone asking for money, payment or account details, and report them.\n- Do not try to sell your own products on the site or lead people elsewhere to sell.\n\nYou can report content with \"Report\" and block people. Accounts that break the rules are warned or closed."}$j$::jsonb, 4)
on conflict (slug) do nothing;
