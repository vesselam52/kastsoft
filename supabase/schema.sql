-- KastSoft veritabanı şeması, 1. aşama
-- Supabase > SQL Editor > New query içine yapıştırıp "Run" ile çalıştırılır.
-- Tekrar çalıştırmak güvenlidir.

-- ─── Üyeler ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null check (username ~ '^[a-zA-Z0-9_]{3,24}$'),
  display_name text,
  birth_date date,                       -- 18 yaş kontrolü için
  role text not null default 'user' check (role in ('user', 'rep', 'admin')),
  -- Temsilci alanları
  ref_code text unique check (ref_code ~ '^[a-zA-Z0-9_-]{2,40}$'),
  gumroad_affiliate_id text,             -- Gumroad Affiliates kimliği
  rep_level text not null default 'bronze' check (rep_level in ('bronze', 'silver', 'gold')),
  commission_rate numeric(4,2) not null default 10,
  referred_by uuid references public.profiles (id),
  -- Durum
  is_blocked boolean not null default false,
  is_verified boolean not null default false,
  gold_until timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.is_adult(d date) returns boolean
language sql immutable as $$ select d is not null and d <= (current_date - interval '18 years')::date $$;

-- Yönetici mi?
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and not is_blocked)
$$;

-- Yönetici e-postaları: bu listedeki e-postayla kayıt olan otomatik yönetici olur.
-- (Kimse okuyamaz; sadece SQL Editor'den eklenir.)
create table if not exists public.admin_emails (email text primary key);
alter table public.admin_emails enable row level security;

-- Yeni kayıtta profil oluştur. 18 yaşından küçükse kayıt reddedilir.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  bd date := nullif(m ->> 'birth_date', '')::date;
  uname text := lower(regexp_replace(coalesce(nullif(m ->> 'username', ''), split_part(new.email, '@', 1)), '[^a-zA-Z0-9_]', '', 'g'));
begin
  if bd is not null and not public.is_adult(bd) then
    raise exception 'UNDER_18';
  end if;
  if length(uname) < 3 then uname := uname || 'uye'; end if;
  uname := left(uname, 18);
  while exists (select 1 from public.profiles where username = uname) loop
    uname := left(uname, 18) || floor(random() * 9000 + 1000)::int;
  end loop;
  insert into public.profiles (id, username, display_name, birth_date, role)
  values (new.id, uname, coalesce(m ->> 'full_name', m ->> 'name', uname), bd,
    case when exists (select 1 from public.admin_emails a where lower(a.email) = lower(new.email)) then 'admin' else 'user' end);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Google ile girenler doğum tarihini sonradan bir kez girer.
create or replace function public.set_birth_date(d date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_adult(d) then raise exception 'UNDER_18'; end if;
  update public.profiles set birth_date = d where id = auth.uid() and birth_date is null;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "profil: kendini gör" on public.profiles;
create policy "profil: kendini gör" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "profil: kendini güncelle" on public.profiles;
create policy "profil: kendini güncelle" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "profil: yönetici günceller" on public.profiles;
create policy "profil: yönetici günceller" on public.profiles for update using (public.is_admin());

-- Üye yalnızca görünen adını değiştirebilir (rol, komisyon vb. değil).
-- Doğum tarihi boşsa bir kez girilebilir.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- SQL Editor'den (auth.uid() boş) veya yöneticiden gelen değişikliklere izin ver
  if auth.uid() is null or public.is_admin() then return new; end if;
  if old.birth_date is not null and new.birth_date is distinct from old.birth_date then raise exception 'FORBIDDEN'; end if;
  if (new.username, new.role, new.ref_code, new.gumroad_affiliate_id, new.rep_level, new.commission_rate,
      new.referred_by, new.is_blocked, new.is_verified, new.gold_until)
     is distinct from
     (old.username, old.role, old.ref_code, old.gumroad_affiliate_id, old.rep_level, old.commission_rate,
      old.referred_by, old.is_blocked, old.is_verified, old.gold_until) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile();

-- Temsilci ref kodundan Gumroad affiliate kimliğini bul (herkese açık, sadece bu bilgi).
create or replace function public.rep_affiliate_id(code text) returns text
language sql stable security definer set search_path = public as $$
  select gumroad_affiliate_id from public.profiles
  where ref_code = code and role in ('rep', 'admin') and not is_blocked limit 1
$$;
grant execute on function public.rep_affiliate_id(text) to anon, authenticated;

-- ─── Ürünler ───────────────────────────────────────────────────────────────
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,80}$'),
  category text not null default 'other' check (category in ('desktop', 'mobile', 'game', 'web', 'other')),
  title jsonb not null default '{}',        -- {"tr": "...", "en": "..."}
  short jsonb not null default '{}',
  description jsonb not null default '{}',
  price numeric(10,2) not null default 0,
  currency text not null default 'TRY',
  gumroad_url text not null default '',
  cover_url text,
  screenshots text[] not null default '{}',
  video_url text,
  demo_url text,
  play_url text,
  platforms text[] not null default '{}',
  featured boolean not null default false,
  gold_included boolean not null default false,
  published boolean not null default false,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products enable row level security;
drop policy if exists "ürün: yayındakileri herkes görür" on public.products;
create policy "ürün: yayındakileri herkes görür" on public.products for select using (published or public.is_admin());
drop policy if exists "ürün: yönetici yönetir" on public.products;
create policy "ürün: yönetici yönetir" on public.products for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();

-- Yönetim paneli özeti
create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return json_build_object(
    'products', (select count(*) from public.products),
    'users', (select count(*) from public.profiles)
  );
end $$;
grant execute on function public.admin_stats() to authenticated;

-- ─── İLK YÖNETİCİ ──────────────────────────────────────────────────────────
-- Kendi e-postanı yönetici listesine ekle (kayıt olmadan önce):
--   insert into public.admin_emails values ('SENIN@EPOSTAN.com');
-- Zaten kayıtlıysan ayrıca:
--   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'SENIN@EPOSTAN.com');
