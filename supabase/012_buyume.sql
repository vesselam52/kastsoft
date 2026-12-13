-- KastSoft 6. aşama: blog, bülten, istek kutusu, doğrulama başvurusu, davet et kazan, Gold etkinlikleri,
-- canlı satış bildirimi, duyuru bildirimi, Kast asistanı kayıtları. Tekrar çalıştırmak güvenlidir.

-- ─── Blog (çok dilli) ──────────────────────────────────────────────────────
create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,100}$'),
  title jsonb not null default '{}',
  summary jsonb not null default '{}',
  body jsonb not null default '{}',          -- Markdown, dile göre
  cover_url text,
  tags text[] not null default '{}',
  product_slugs text[] not null default '{}', -- yazının bağlı olduğu ürünler
  published boolean not null default false,
  published_at timestamptz not null default now(),
  views int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select public._admin_table('public.blog_posts', 'published and published_at <= now()');
create or replace function public.blog_view(s text) returns void
language sql security definer set search_path = public as $$
  update public.blog_posts set views = views + 1 where slug = s and published
$$;
grant execute on function public.blog_view(text) to anon, authenticated;

-- ─── E-posta bülteni ───────────────────────────────────────────────────────
create table if not exists public.newsletter (
  email text primary key check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  lang text not null default 'tr',
  topics text[] not null default '{news,deals}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.newsletter enable row level security;
drop policy if exists "bülten: yönetici" on public.newsletter;
create policy "bülten: yönetici" on public.newsletter for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.newsletter_subscribe(e text, l text default 'tr') returns void
language plpgsql security definer set search_path = public as $$
begin
  if e !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then raise exception 'BAD_EMAIL'; end if;
  insert into public.newsletter (email, lang) values (lower(trim(e)), coalesce(nullif(l, ''), 'tr'))
  on conflict (email) do update set active = true, lang = excluded.lang;
end $$;
create or replace function public.newsletter_unsubscribe(e text) returns void
language sql security definer set search_path = public as $$
  update public.newsletter set active = false where email = lower(trim(e))
$$;
grant execute on function public.newsletter_subscribe(text, text), public.newsletter_unsubscribe(text) to anon, authenticated;

-- Site içi duyuru: yönetici tüm üyelere bildirim gönderir (yeni ürün, indirim vb.)
create or replace function public.broadcast(msg text, link text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  insert into public.notifications (user_id, kind, actor, ref, body)
  select id, 'system', null, link, left(msg, 300) from public.profiles where not is_blocked;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.broadcast(text, text) to authenticated;

-- ─── İstek kutusu ve oylama ────────────────────────────────────────────────
create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (length(title) between 5 and 120),
  body text check (length(body) <= 2000),
  category text not null default 'product' check (category in ('product', 'feature', 'game', 'other')),
  status text not null default 'open' check (status in ('open', 'planned', 'in_progress', 'done', 'declined')),
  admin_note text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.idea_votes (
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  primary key (idea_id, user_id)
);
alter table public.ideas enable row level security;
alter table public.idea_votes enable row level security;
drop policy if exists "fikir: oku" on public.ideas;
create policy "fikir: oku" on public.ideas for select using (not hidden or user_id = auth.uid() or public.is_admin());
drop policy if exists "fikir: yaz" on public.ideas;
create policy "fikir: yaz" on public.ideas for insert to authenticated with check (user_id = auth.uid() and status = 'open' and not hidden and admin_note is null
  and (select count(*) from public.ideas x where x.user_id = auth.uid() and x.created_at > now() - interval '1 day') < 5);
drop policy if exists "fikir: sil" on public.ideas;
create policy "fikir: sil" on public.ideas for delete to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "fikir: yönetici" on public.ideas;
create policy "fikir: yönetici" on public.ideas for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "oy: oku" on public.idea_votes;
create policy "oy: oku" on public.idea_votes for select using (true);
drop policy if exists "oy: ver" on public.idea_votes;
create policy "oy: ver" on public.idea_votes for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "oy: geri al" on public.idea_votes;
create policy "oy: geri al" on public.idea_votes for delete to authenticated using (user_id = auth.uid());

create or replace function public.idea_list(sort text default 'top', st text default '')
returns table (id uuid, title text, body text, category text, status text, admin_note text, created_at timestamptz,
  username text, display_name text, votes int, voted boolean, mine boolean)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.body, i.category, i.status, i.admin_note, i.created_at, p.username, p.display_name,
    (select count(*)::int from public.idea_votes v where v.idea_id = i.id),
    exists (select 1 from public.idea_votes v where v.idea_id = i.id and v.user_id = auth.uid()),
    i.user_id = auth.uid()
  from public.ideas i join public.profiles p on p.id = i.user_id
  where not i.hidden and (coalesce(st, '') = '' or i.status = st)
  order by case when sort = 'new' then extract(epoch from i.created_at) else (select count(*) from public.idea_votes v where v.idea_id = i.id) end desc, i.created_at desc
  limit 200
$$;
grant execute on function public.idea_list(text, text) to anon, authenticated;

-- Fikrin durumu değişince sahibine bildirim
create or replace function public.idea_status_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.notifications (user_id, kind, actor, ref, body) values (new.user_id, 'idea_' || new.status, null, new.id::text, new.title);
  end if;
  return new;
end $$;
drop trigger if exists ideas_notify on public.ideas;
create trigger ideas_notify after update on public.ideas for each row execute function public.idea_status_notify();

-- ─── Doğrulanmış profil başvurusu ──────────────────────────────────────────
create table if not exists public.verify_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  note text check (length(note) <= 500),
  link text check (length(link) <= 300),     -- ör. sosyal medya hesabı
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.verify_requests enable row level security;
drop policy if exists "doğrulama: kendi" on public.verify_requests;
create policy "doğrulama: kendi" on public.verify_requests for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "doğrulama: başvur" on public.verify_requests;
create policy "doğrulama: başvur" on public.verify_requests for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and admin_note is null);
drop policy if exists "doğrulama: yeniden" on public.verify_requests;
create policy "doğrulama: yeniden" on public.verify_requests for delete to authenticated using (user_id = auth.uid() and status = 'rejected');
drop policy if exists "doğrulama: yönetici" on public.verify_requests;
create policy "doğrulama: yönetici" on public.verify_requests for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.verify_decide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    new.decided_at := now();
    update public.profiles set is_verified = (new.status = 'approved') where id = new.user_id;
    insert into public.notifications (user_id, kind, actor, body) values (new.user_id, 'verify_' || new.status, null, null);
  end if;
  return new;
end $$;
drop trigger if exists verify_decide on public.verify_requests;
create trigger verify_decide before update on public.verify_requests for each row execute function public.verify_decide();

-- ─── Davet et kazan (temsilci sisteminden ayrı) ────────────────────────────
alter table public.profiles add column if not exists invited_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column if not exists invite_rewarded boolean not null default false;

-- guard_profile: invited_by / invite_rewarded kullanıcı tarafından değiştirilemez
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if old.birth_date is not null and new.birth_date is distinct from old.birth_date then raise exception 'FORBIDDEN'; end if;
  if (new.username, new.role, new.ref_code, new.gumroad_affiliate_id, new.rep_level, new.commission_rate,
      new.referred_by, new.is_blocked, new.is_verified, new.gold_until, new.gumroad_email, new.rate_synced, new.invited_by, new.invite_rewarded)
     is distinct from
     (old.username, old.role, old.ref_code, old.gumroad_affiliate_id, old.rep_level, old.commission_rate,
      old.referred_by, old.is_blocked, old.is_verified, old.gold_until, old.gumroad_email, old.rate_synced, old.invited_by, old.invite_rewarded) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;

-- Yeni üye, kayıttan sonraki 7 gün içinde davet kodunu (davet edenin kullanıcı adı) bağlar
create or replace function public.claim_invite(code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me public.profiles; inv uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.invited_by is not null or me.created_at < now() - interval '7 days' then return false; end if;
  select id into inv from public.profiles where lower(username) = lower(trim(code)) and id <> me.id and not is_blocked;
  if inv is null then return false; end if;
  update public.profiles set invited_by = inv where id = me.id;
  insert into public.notifications (user_id, kind, actor, body) values (inv, 'invite_join', me.id, null);
  return true;
end $$;
grant execute on function public.claim_invite(text) to authenticated;

-- Davet edilen ilk alışverişini yapınca davet edene Gold günü (site_settings.invite.gold_days, varsayılan 7)
create or replace function public.invite_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare u public.profiles; days int; on_ boolean;
begin
  if new.refunded or new.email is null then return new; end if;
  select coalesce((value ->> 'enabled')::boolean, true), coalesce((value ->> 'gold_days')::int, 7) into on_, days
    from public.site_settings where key = 'invite';
  if on_ is false then return new; end if;
  days := coalesce(days, 7);
  select p.* into u from public.profiles p join auth.users a on a.id = p.id where lower(a.email) = lower(new.email) limit 1;
  if u.id is null or u.invited_by is null or u.invite_rewarded then return new; end if;
  update public.profiles set invite_rewarded = true where id = u.id;
  update public.profiles set gold_until = greatest(coalesce(gold_until, now()), now()) + make_interval(days => days) where id = u.invited_by;
  insert into public.notifications (user_id, kind, actor, body) values (u.invited_by, 'invite_reward', u.id, null);
  return new;
end $$;
drop trigger if exists purchases_invite on public.purchases;
create trigger purchases_invite after insert on public.purchases for each row execute function public.invite_reward();

create or replace function public.my_invites() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'joined', (select count(*) from public.profiles where invited_by = auth.uid()),
    'rewarded', (select count(*) from public.profiles where invited_by = auth.uid() and invite_rewarded),
    'gold_days', coalesce((select (value ->> 'gold_days')::int from public.site_settings where key = 'invite'), 7),
    'invited_by', (select username from public.profiles where id = (select invited_by from public.profiles where id = auth.uid())))
$$;
grant execute on function public.my_invites() to authenticated;

-- ─── Gold'a özel etkinlikler ───────────────────────────────────────────────
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'live' check (kind in ('live', 'early', 'beta', 'other')),
  title jsonb not null default '{}',
  description jsonb not null default '{}',
  cover_url text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  link text,                                  -- sadece Gold üyelere gösterilir
  gold_only boolean not null default true,
  product_slug text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.events enable row level security;
drop policy if exists "etkinlik: yönetici" on public.events;
create policy "etkinlik: yönetici" on public.events for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_gold(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and (gold_until > now() or role = 'admin'))
$$;
-- Etkinlik listesi: link sadece Gold'a (ya da herkese açık etkinlikte giriş yapmışa)
create or replace function public.event_list() returns table (id uuid, kind text, title jsonb, description jsonb, cover_url text,
  starts_at timestamptz, ends_at timestamptz, gold_only boolean, product_slug text, link text, can_join boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.title, e.description, e.cover_url, e.starts_at, e.ends_at, e.gold_only, e.product_slug,
    case when (not e.gold_only and auth.uid() is not null) or public.is_gold() then e.link end,
    (not e.gold_only and auth.uid() is not null) or public.is_gold()
  from public.events e
  where e.active and coalesce(e.ends_at, e.starts_at + interval '1 day') > now() - interval '1 day'
  order by e.starts_at
$$;
grant execute on function public.event_list() to anon, authenticated;

-- ─── Canlı satış bildirimi ("biri az önce X'i aldı") ────────────────────────
-- Kişisel bilgi yok: sadece ürün ve zaman
create or replace function public.recent_sales(lim int default 10) returns table (product_slug text, purchased_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pu.product_slug, pu.purchased_at from public.purchases pu
  join public.products p on p.slug = pu.product_slug and p.published
  where not pu.refunded and pu.purchased_at > now() - interval '14 days'
  order by pu.purchased_at desc limit least(greatest(lim, 1), 20)
$$;
grant execute on function public.recent_sales(int) to anon, authenticated;

-- ─── Kast asistanı: sohbet kayıtları (kötüye kullanım sınırı için) ─────────
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  ip_hash text,
  mode text not null default 'chat',
  tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_time on public.ai_usage (created_at desc);
alter table public.ai_usage enable row level security;
drop policy if exists "ai: yönetici" on public.ai_usage;
create policy "ai: yönetici" on public.ai_usage for select to authenticated using (public.is_admin());

-- ─── Yönetici hatırlatmaları: doğrulama başvuruları ve yeni fikirler ───────
create or replace function public.admin_reminders() returns json
language plpgsql stable security definer set search_path = public as $$
declare cfg public.gumroad_config; ping_live boolean;
begin
  if not public.is_admin() then return null; end if;
  select * into cfg from public.gumroad_config where id = 1;
  ping_live := cfg.last_ping_at is not null and cfg.last_ping_at > now() - interval '45 days';
  return json_build_object(
    'apps', (select count(*) from public.rep_applications where status = 'pending'),
    'rate_sync', (select count(*) from public.profiles where role = 'rep' and not rate_synced),
    'unmatched', (select count(*) from public.rep_sale_events where rep_id is null and affiliate is not null and kind = 'sale'),
    'ping_setup', cfg.last_ping_at is null,
    'report_due', not ping_live and (cfg.last_import_at is null or cfg.last_import_at < date_trunc('month', now())),
    'last_ping_at', cfg.last_ping_at,
    'last_import_at', cfg.last_import_at,
    'reports', (select count(*) from public.reports where status = 'open'),
    'verify', (select count(*) from public.verify_requests where status = 'pending'),
    'ideas', (select count(*) from public.ideas where status = 'open' and created_at > now() - interval '7 days')
  );
end $$;

-- ─── Genel istatistikler (yönetici paneli) ─────────────────────────────────
create or replace function public.growth_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then return null; end if;
  return json_build_object(
    'users', (select count(*) from public.profiles), 'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'gold', (select count(*) from public.profiles where gold_until > now()), 'verified', (select count(*) from public.profiles where is_verified),
    'newsletter', (select count(*) from public.newsletter where active), 'ideas', (select count(*) from public.ideas),
    'invites', (select count(*) from public.profiles where invited_by is not null), 'blog_views', (select coalesce(sum(views), 0) from public.blog_posts),
    'ai_7d', (select count(*) from public.ai_usage where created_at > now() - interval '7 days'),
    'sales_30d', (select count(*) from public.purchases where not refunded and purchased_at > now() - interval '30 days'),
    'revenue_30d', (select coalesce(sum(price), 0) from public.purchases where not refunded and purchased_at > now() - interval '30 days'),
    'signups_daily', (select coalesce(json_agg(json_build_object('d', d, 'n', n) order by d), '[]') from (
      select date_trunc('day', created_at)::date d, count(*) n from public.profiles where created_at > now() - interval '30 days' group by 1) x),
    'sales_daily', (select coalesce(json_agg(json_build_object('d', d, 'n', n, 'r', r) order by d), '[]') from (
      select date_trunc('day', purchased_at)::date d, count(*) n, sum(price) r from public.purchases where not refunded and purchased_at > now() - interval '30 days' group by 1) x));
end $$;
grant execute on function public.growth_stats() to authenticated;

-- Özellik anahtarları
update public.site_settings set value = value || '{"blog": true, "ideas": true, "events": true, "ai": true, "live_sales": true, "invite": true}'::jsonb
  where key = 'features' and not (value ? 'blog');
insert into public.site_settings (key, value) values ('invite', '{"enabled": true, "gold_days": 7}') on conflict (key) do nothing;
insert into public.site_settings (key, value) values ('ai', '{"enabled": true, "daily_limit": 30, "name": "Kast"}') on conflict (key) do nothing;
