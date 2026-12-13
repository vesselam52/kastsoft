-- KastSoft 4. aşama: Topluluk ve Tanış
-- Profil, takip, arkadaşlık, gönderi/yorum/beğeni, mesajlar, gruplar, bildirimler, engelle/şikayet, uyum skoru.
-- Sadece 18+ üyeler (kayıtta doğrulanır). Tekrar çalıştırmak güvenlidir.

-- ─── Sosyal profil ─────────────────────────────────────────────────────────
create table if not exists public.social_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bio text check (length(bio) <= 500),
  avatar_url text check (length(avatar_url) <= 500),
  city text check (length(city) <= 80),
  gender text not null default '' check (gender in ('', 'female', 'male', 'other')),
  meet_enabled boolean not null default false,          -- Tanış bölümünde görünsün mü
  meet_looking text not null default 'friends' check (meet_looking in ('friends', 'chat', 'gaming', 'meet')),
  meet_gender text not null default '' check (meet_gender in ('', 'female', 'male', 'other')),  -- kimleri görmek istiyor ('' = herkes)
  show_age boolean not null default true,
  interests text[] not null default '{}',
  liked_products text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.social_profiles enable row level security;
drop policy if exists "sosyal: oku" on public.social_profiles;
create policy "sosyal: oku" on public.social_profiles for select to authenticated using (true);
drop policy if exists "sosyal: kendi ekle" on public.social_profiles;
create policy "sosyal: kendi ekle" on public.social_profiles for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "sosyal: kendi güncelle" on public.social_profiles;
create policy "sosyal: kendi güncelle" on public.social_profiles for update to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

-- Topluluğa katılabilir mi? (engelli değil, 18+)
create or replace function public.can_social(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and not p.is_blocked and public.is_adult(p.birth_date))
$$;

-- Herkese açık profil bilgisi (gizli alanlar yok)
create or replace view public.pub_profiles as
  select p.id, p.username, p.display_name, p.is_verified, (p.gold_until > now()) as gold, p.role,
    case when coalesce(s.show_age, true) and p.birth_date is not null then date_part('year', age(p.birth_date))::int end as age,
    s.bio, s.avatar_url, s.city, coalesce(s.gender, '') as gender, coalesce(s.meet_enabled, false) as meet_enabled,
    coalesce(s.meet_looking, 'friends') as meet_looking, coalesce(s.interests, '{}') as interests,
    coalesce(s.liked_products, '{}') as liked_products, p.created_at
  from public.profiles p left join public.social_profiles s on s.user_id = p.id
  where not p.is_blocked;
revoke all on public.pub_profiles from anon;
grant select on public.pub_profiles to authenticated;

-- ─── Engelleme ─────────────────────────────────────────────────────────────
create table if not exists public.blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked), check (blocker <> blocked)
);
alter table public.blocks enable row level security;
drop policy if exists "engel: kendi" on public.blocks;
create policy "engel: kendi" on public.blocks for all to authenticated using (blocker = auth.uid() or public.is_admin()) with check (blocker = auth.uid());

create or replace function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a))
$$;

-- ─── Takip ve arkadaşlık ───────────────────────────────────────────────────
create table if not exists public.follows (
  follower uuid not null references public.profiles (id) on delete cascade,
  followee uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee), check (follower <> followee)
);
alter table public.follows enable row level security;
drop policy if exists "takip: oku" on public.follows;
create policy "takip: oku" on public.follows for select to authenticated using (true);
drop policy if exists "takip: ekle" on public.follows;
create policy "takip: ekle" on public.follows for insert to authenticated
  with check (follower = auth.uid() and public.can_social() and not public.blocked_between(follower, followee));
drop policy if exists "takip: sil" on public.follows;
create policy "takip: sil" on public.follows for delete to authenticated using (follower = auth.uid() or followee = auth.uid() or public.is_admin());

create table if not exists public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee), check (requester <> addressee)
);
alter table public.friendships enable row level security;
drop policy if exists "arkadaş: oku" on public.friendships;
create policy "arkadaş: oku" on public.friendships for select to authenticated
  using (requester = auth.uid() or addressee = auth.uid() or status = 'accepted' or public.is_admin());
drop policy if exists "arkadaş: iste" on public.friendships;
create policy "arkadaş: iste" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending' and public.can_social() and not public.blocked_between(requester, addressee)
    and not exists (select 1 from public.friendships f where f.requester = addressee and f.addressee = requester));
drop policy if exists "arkadaş: kabul" on public.friendships;
create policy "arkadaş: kabul" on public.friendships for update to authenticated using (addressee = auth.uid()) with check (addressee = auth.uid());
drop policy if exists "arkadaş: sil" on public.friendships;
create policy "arkadaş: sil" on public.friendships for delete to authenticated using (requester = auth.uid() or addressee = auth.uid() or public.is_admin());

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships where status = 'accepted'
    and ((requester = a and addressee = b) or (requester = b and addressee = a)))
$$;

-- ─── Gruplar ───────────────────────────────────────────────────────────────
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (length(name) between 3 and 80),
  description text check (length(description) <= 1000),
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  is_private boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.groups enable row level security;
alter table public.group_members enable row level security;

create or replace function public.is_member(g uuid, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = uid)
$$;

drop policy if exists "grup: oku" on public.groups;
create policy "grup: oku" on public.groups for select to authenticated using (not hidden or owner = auth.uid() or public.is_admin());
drop policy if exists "grup: kur" on public.groups;
create policy "grup: kur" on public.groups for insert to authenticated with check (owner = auth.uid() and not hidden and public.can_social());
drop policy if exists "grup: düzenle" on public.groups;
create policy "grup: düzenle" on public.groups for update to authenticated using (owner = auth.uid() or public.is_admin()) with check (owner = auth.uid() or public.is_admin());
drop policy if exists "grup: sil" on public.groups;
create policy "grup: sil" on public.groups for delete to authenticated using (owner = auth.uid() or public.is_admin());

drop policy if exists "üye: oku" on public.group_members;
create policy "üye: oku" on public.group_members for select to authenticated using (true);
drop policy if exists "üye: katıl" on public.group_members;
create policy "üye: katıl" on public.group_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member' and public.can_social()
    and exists (select 1 from public.groups g where g.id = group_id and not g.hidden and not g.is_private));
drop policy if exists "üye: ayrıl" on public.group_members;
create policy "üye: ayrıl" on public.group_members for delete to authenticated
  using (user_id = auth.uid() or public.is_admin() or exists (select 1 from public.groups g where g.id = group_id and g.owner = auth.uid()));

-- Grup kurulunca sahibi üye olur
create or replace function public.group_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.group_members (group_id, user_id, role) values (new.id, new.owner, 'owner') on conflict do nothing;
  return new;
end $$;
drop trigger if exists groups_owner on public.groups;
create trigger groups_owner after insert on public.groups for each row execute function public.group_owner_member();

-- ─── Gönderi, yorum, beğeni ────────────────────────────────────────────────
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  image_url text check (length(image_url) <= 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists posts_created on public.posts (created_at desc);
create index if not exists posts_user on public.posts (user_id, created_at desc);
create index if not exists posts_group on public.posts (group_id, created_at desc);
alter table public.posts enable row level security;
drop policy if exists "gönderi: oku" on public.posts;
create policy "gönderi: oku" on public.posts for select to authenticated using (
  public.is_admin() or user_id = auth.uid() or (not hidden and not public.blocked_between(user_id, auth.uid())
    and (group_id is null or exists (select 1 from public.groups g where g.id = group_id and not g.hidden and (not g.is_private or public.is_member(g.id))))));
drop policy if exists "gönderi: yaz" on public.posts;
create policy "gönderi: yaz" on public.posts for insert to authenticated
  with check (user_id = auth.uid() and not hidden and public.can_social() and (group_id is null or public.is_member(group_id)));
drop policy if exists "gönderi: düzenle" on public.posts;
create policy "gönderi: düzenle" on public.posts for update to authenticated using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "gönderi: sil" on public.posts;
create policy "gönderi: sil" on public.posts for delete to authenticated using (user_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.groups g where g.id = group_id and g.owner = auth.uid()));

-- Kullanıcı "hidden" alanını değiştiremez (sadece yönetici)
create or replace function public.guard_hidden() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden is distinct from old.hidden and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return new;
end $$;
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before update on public.posts for each row execute function public.guard_hidden();
drop trigger if exists groups_guard on public.groups;
create trigger groups_guard before update on public.groups for each row execute function public.guard_hidden();

-- Basit spam freni: saatte en fazla 20 gönderi, 60 yorum, 120 mesaj
create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; lim int;
begin
  if public.is_admin() then return new; end if;
  if tg_table_name = 'posts' then
    select count(*) into n from public.posts where user_id = new.user_id and created_at > now() - interval '1 hour'; lim := 20;
  elsif tg_table_name = 'comments' then
    select count(*) into n from public.comments where user_id = new.user_id and created_at > now() - interval '1 hour'; lim := 60;
  else
    select count(*) into n from public.messages where sender = new.sender and created_at > now() - interval '1 hour'; lim := 120;
  end if;
  if n >= lim then raise exception 'RATE_LIMIT'; end if;
  return new;
end $$;
drop trigger if exists posts_rate on public.posts;
create trigger posts_rate before insert on public.posts for each row execute function public.rate_limit();

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 1000),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists comments_post on public.comments (post_id, created_at);
alter table public.comments enable row level security;
drop policy if exists "yorum: oku" on public.comments;
create policy "yorum: oku" on public.comments for select to authenticated using (
  public.is_admin() or user_id = auth.uid() or (not hidden and not public.blocked_between(user_id, auth.uid())
    and exists (select 1 from public.posts p where p.id = post_id)));
drop policy if exists "yorum: yaz" on public.comments;
create policy "yorum: yaz" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and not hidden and public.can_social()
    and exists (select 1 from public.posts p where p.id = post_id and not p.hidden and not public.blocked_between(p.user_id, auth.uid())
      and (p.group_id is null or public.is_member(p.group_id))));
drop policy if exists "yorum: sil" on public.comments;
create policy "yorum: sil" on public.comments for delete to authenticated using (user_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));
drop policy if exists "yorum: yönetici" on public.comments;
create policy "yorum: yönetici" on public.comments for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop trigger if exists comments_rate on public.comments;
create trigger comments_rate before insert on public.comments for each row execute function public.rate_limit();

create table if not exists public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;
drop policy if exists "beğeni: oku" on public.post_likes;
create policy "beğeni: oku" on public.post_likes for select to authenticated using (true);
drop policy if exists "beğeni: ekle" on public.post_likes;
create policy "beğeni: ekle" on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.can_social() and exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "beğeni: sil" on public.post_likes;
create policy "beğeni: sil" on public.post_likes for delete to authenticated using (user_id = auth.uid());

-- ─── Özel mesajlar ─────────────────────────────────────────────────────────
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender <> recipient)
);
create index if not exists messages_pair on public.messages (least(sender, recipient), greatest(sender, recipient), created_at desc);
create index if not exists messages_recipient on public.messages (recipient, read_at);
alter table public.messages enable row level security;
drop policy if exists "mesaj: oku" on public.messages;
create policy "mesaj: oku" on public.messages for select to authenticated using (sender = auth.uid() or recipient = auth.uid());
drop policy if exists "mesaj: gönder" on public.messages;
create policy "mesaj: gönder" on public.messages for insert to authenticated
  with check (sender = auth.uid() and read_at is null and public.can_social() and public.can_social(recipient)
    and not public.blocked_between(sender, recipient));
drop policy if exists "mesaj: okundu" on public.messages;
create policy "mesaj: okundu" on public.messages for update to authenticated using (recipient = auth.uid()) with check (recipient = auth.uid());
drop trigger if exists messages_rate on public.messages;
create trigger messages_rate before insert on public.messages for each row execute function public.rate_limit();

-- Okundu dışında mesaj değiştirilemez
create or replace function public.guard_message() returns trigger
language plpgsql as $$
begin
  if (new.sender, new.recipient, new.body, new.created_at) is distinct from (old.sender, old.recipient, old.body, old.created_at) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before update on public.messages for each row execute function public.guard_message();

-- Sohbet listesi
create or replace function public.my_conversations()
returns table (other uuid, username text, display_name text, avatar_url text, is_verified boolean, gold boolean,
  last_body text, last_at timestamptz, last_mine boolean, unread int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select case when m.sender = auth.uid() then m.recipient else m.sender end as o, m.*
    from public.messages m where m.sender = auth.uid() or m.recipient = auth.uid()
  ), last as (
    select distinct on (o) o, body, created_at, sender = auth.uid() as mine_ from mine order by o, created_at desc
  )
  select l.o, p.username, p.display_name, p.avatar_url, p.is_verified, p.gold, l.body, l.created_at, l.mine_,
    (select count(*)::int from mine x where x.o = l.o and x.recipient = auth.uid() and x.read_at is null)
  from last l join public.pub_profiles p on p.id = l.o
  where not public.blocked_between(auth.uid(), l.o)
  order by l.created_at desc
$$;
grant execute on function public.my_conversations() to authenticated;

-- ─── Bildirimler ───────────────────────────────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,                -- follow, friend_request, friend_accept, like, comment, message, group_join, system
  actor uuid references public.profiles (id) on delete cascade,
  ref text,                          -- ilgili gönderi / grup vb.
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "bildirim: kendi" on public.notifications;
create policy "bildirim: kendi" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "bildirim: okundu" on public.notifications;
create policy "bildirim: okundu" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "bildirim: sil" on public.notifications;
create policy "bildirim: sil" on public.notifications for delete to authenticated using (user_id = auth.uid());
drop policy if exists "bildirim: yönetici" on public.notifications;
create policy "bildirim: yönetici" on public.notifications for insert to authenticated with check (public.is_admin());

create or replace function public.notify(target uuid, k text, who uuid, r text default null, b text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if target is null or target = who or public.blocked_between(target, who) then return; end if;
  -- aynı bildirimi kısa sürede tekrarlama
  if k <> 'message' and exists (select 1 from public.notifications where user_id = target and kind = k and actor is not distinct from who
      and ref is not distinct from r and created_at > now() - interval '1 hour') then return; end if;
  insert into public.notifications (user_id, kind, actor, ref, body) values (target, k, who, r, left(b, 140));
end $$;
revoke all on function public.notify(uuid, text, uuid, text, text) from public, anon, authenticated;

create or replace function public.social_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if tg_table_name = 'follows' then
    perform public.notify(new.followee, 'follow', new.follower);
  elsif tg_table_name = 'friendships' then
    if tg_op = 'INSERT' then perform public.notify(new.addressee, 'friend_request', new.requester);
    elsif new.status = 'accepted' and old.status <> 'accepted' then perform public.notify(new.requester, 'friend_accept', new.addressee); end if;
  elsif tg_table_name = 'post_likes' then
    select user_id into owner from public.posts where id = new.post_id;
    perform public.notify(owner, 'like', new.user_id, new.post_id::text);
  elsif tg_table_name = 'comments' then
    select user_id into owner from public.posts where id = new.post_id;
    perform public.notify(owner, 'comment', new.user_id, new.post_id::text, new.body);
  elsif tg_table_name = 'messages' then
    -- okunmamış mesaj bildirimi: aynı kişiden okunmamış bildirim varsa yenisini ekleme
    if not exists (select 1 from public.notifications where user_id = new.recipient and kind = 'message' and actor = new.sender and not read) then
      perform public.notify(new.recipient, 'message', new.sender, null, new.body);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists follows_notify on public.follows;
create trigger follows_notify after insert on public.follows for each row execute function public.social_notify();
drop trigger if exists friendships_notify on public.friendships;
create trigger friendships_notify after insert or update on public.friendships for each row execute function public.social_notify();
drop trigger if exists likes_notify on public.post_likes;
create trigger likes_notify after insert on public.post_likes for each row execute function public.social_notify();
drop trigger if exists comments_notify on public.comments;
create trigger comments_notify after insert on public.comments for each row execute function public.social_notify();
drop trigger if exists messages_notify on public.messages;
create trigger messages_notify after insert on public.messages for each row execute function public.social_notify();

-- Engellenince takip/arkadaşlık bağları kopsun
create or replace function public.on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.follows where (follower = new.blocker and followee = new.blocked) or (follower = new.blocked and followee = new.blocker);
  delete from public.friendships where (requester = new.blocker and addressee = new.blocked) or (requester = new.blocked and addressee = new.blocker);
  return new;
end $$;
drop trigger if exists blocks_cut on public.blocks;
create trigger blocks_cut after insert on public.blocks for each row execute function public.on_block();

-- ─── Şikayetler ────────────────────────────────────────────────────────────
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  target_kind text not null check (target_kind in ('user', 'post', 'comment', 'message', 'group')),
  target_id text not null,
  target_user uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in ('spam', 'abuse', 'fake', 'sexual', 'underage', 'scam', 'other')),
  details text check (length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  admin_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists reports_status on public.reports (status, created_at desc);
alter table public.reports enable row level security;
drop policy if exists "şikayet: gönder" on public.reports;
create policy "şikayet: gönder" on public.reports for insert to authenticated
  with check (reporter = auth.uid() and status = 'open' and admin_note is null);
drop policy if exists "şikayet: kendi" on public.reports;
create policy "şikayet: kendi" on public.reports for select to authenticated using (reporter = auth.uid() or public.is_admin());
drop policy if exists "şikayet: yönetici" on public.reports;
create policy "şikayet: yönetici" on public.reports for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "şikayet: yönetici sil" on public.reports;
create policy "şikayet: yönetici sil" on public.reports for delete to authenticated using (public.is_admin());

-- Yönetici için şikayet listesi (hedef içerik ve kişiyle)
create or replace function public.admin_reports(st text default 'open')
returns table (id uuid, target_kind text, target_id text, reason text, details text, status text, admin_note text, created_at timestamptz,
  reporter_name text, target_user uuid, target_name text, target_blocked boolean, content text, content_hidden boolean, open_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select r.id, r.target_kind, r.target_id, r.reason, r.details, r.status, r.admin_note, r.created_at,
    rp.username, r.target_user, tp.username, coalesce(tp.is_blocked, false),
    case r.target_kind
      when 'post' then (select body from public.posts where posts.id::text = r.target_id)
      when 'comment' then (select body from public.comments where comments.id::text = r.target_id)
      when 'message' then (select body from public.messages where messages.id::text = r.target_id)
      when 'group' then (select name || ' — ' || coalesce(description, '') from public.groups where groups.id::text = r.target_id)
      else (select bio from public.social_profiles where social_profiles.user_id::text = r.target_id) end,
    case r.target_kind
      when 'post' then (select hidden from public.posts where posts.id::text = r.target_id)
      when 'comment' then (select hidden from public.comments where comments.id::text = r.target_id)
      when 'group' then (select hidden from public.groups where groups.id::text = r.target_id)
      else null end,
    (select count(*)::int from public.reports x where x.target_user = r.target_user and x.status = 'open')
  from public.reports r
  left join public.profiles rp on rp.id = r.reporter
  left join public.profiles tp on tp.id = r.target_user
  where st = 'all' or r.status = st
  order by r.created_at desc limit 500;
end $$;
grant execute on function public.admin_reports(text) to authenticated;

-- Şikayet edilen mesajı yönetici görebilsin diye: şikayet eden kendi mesajlaşmasındaki mesajı bildirir (RLS ile zaten kendi görebildiği)

-- ─── Akış ──────────────────────────────────────────────────────────────────
-- scope: 'all' herkes, 'following' takip ettiklerim + arkadaşlarım + ben, 'user' bir kişinin, 'group' bir grubun
create or replace function public.feed(scope text default 'all', target uuid default null, before timestamptz default null, lim int default 20)
returns table (id uuid, user_id uuid, group_id uuid, group_name text, group_slug text, body text, image_url text, created_at timestamptz,
  username text, display_name text, avatar_url text, is_verified boolean, gold boolean,
  likes int, comments int, liked boolean, mine boolean)
language sql stable security invoker set search_path = public as $$
  select p.id, p.user_id, p.group_id, g.name, g.slug, p.body, p.image_url, p.created_at,
    a.username, a.display_name, a.avatar_url, a.is_verified, a.gold,
    (select count(*)::int from public.post_likes l where l.post_id = p.id),
    (select count(*)::int from public.comments c where c.post_id = p.id and not c.hidden),
    exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()),
    p.user_id = auth.uid()
  from public.posts p
  join public.pub_profiles a on a.id = p.user_id
  left join public.groups g on g.id = p.group_id
  where not p.hidden
    and (before is null or p.created_at < before)
    and case scope
      when 'following' then p.group_id is null and (p.user_id = auth.uid()
        or exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.user_id)
        or public.are_friends(auth.uid(), p.user_id))
      when 'user' then p.user_id = target and p.group_id is null
      when 'group' then p.group_id = target
      when 'post' then p.id = target
      else p.group_id is null end
  order by p.created_at desc
  limit least(greatest(lim, 1), 50)
$$;
grant execute on function public.feed(text, uuid, timestamptz, int) to authenticated;

-- ─── Profil özeti ──────────────────────────────────────────────────────────
create or replace function public.profile_info(uname text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.pub_profiles; me uuid := auth.uid(); fr public.friendships;
begin
  if me is null then return null; end if;
  select * into p from public.pub_profiles where lower(username) = lower(uname);
  if p.id is null then return null; end if;
  select * into fr from public.friendships where (requester = me and addressee = p.id) or (requester = p.id and addressee = me) limit 1;
  return to_jsonb(p) || jsonb_build_object(
    'followers', (select count(*) from public.follows where followee = p.id),
    'following', (select count(*) from public.follows where follower = p.id),
    'friends', (select count(*) from public.friendships where status = 'accepted' and (requester = p.id or addressee = p.id)),
    'posts', (select count(*) from public.posts where user_id = p.id and not hidden and group_id is null),
    'i_follow', exists (select 1 from public.follows where follower = me and followee = p.id),
    'follows_me', exists (select 1 from public.follows where follower = p.id and followee = me),
    'friend', case when fr.requester is null then 'none' when fr.status = 'accepted' then 'friends'
                   when fr.requester = me then 'sent' else 'received' end,
    'i_blocked', exists (select 1 from public.blocks where blocker = me and blocked = p.id),
    'blocked_me', exists (select 1 from public.blocks where blocker = p.id and blocked = me),
    'me', p.id = me,
    'compat', case when p.id = me then null else public.compat(me, p.id) end,
    'badges', public.user_badges(p.id));
end $$;

-- ─── Uyum skoru (Tanış) ────────────────────────────────────────────────────
-- Ortak ilgi alanları + beğenilen/alınan/favori ürünler + aynı şehir
create or replace function public.taste(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x) filter (where x is not null and x <> ''), '{}') from (
    select unnest(s.interests) as x from public.social_profiles s where s.user_id = uid
    union all select 'p:' || unnest(s.liked_products) from public.social_profiles s where s.user_id = uid
    union all select 'p:' || f.product_slug from public.favorites f where f.user_id = uid
    union all select 'p:' || pu.product_slug from public.purchases pu join auth.users u on lower(u.email) = lower(pu.email)
      where u.id = uid and not pu.refunded and pu.product_slug is not null
  ) t
$$;

create or replace function public.compat(a uuid, b uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare ta text[] := public.taste(a); tb text[] := public.taste(b); inter int; uni int; s int; ca text; cb text;
begin
  select count(*) into inter from (select unnest(ta) intersect select unnest(tb)) x;
  select count(*) into uni from (select unnest(ta) union select unnest(tb)) x;
  select lower(trim(city)) into ca from public.social_profiles where user_id = a;
  select lower(trim(city)) into cb from public.social_profiles where user_id = b;
  if uni = 0 then s := 50; else s := 40 + round(55.0 * inter / uni)::int + least(inter, 5); end if;
  if coalesce(ca, '') <> '' and ca = cb then s := s + 5; end if;
  return least(greatest(s, 10), 99);
end $$;

-- Rozetler (ürün alan / aktif kullanıcılar, seviye sistemi)
create or replace function public.user_badges(uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select
      (select count(*) from public.purchases pu join auth.users u on lower(u.email) = lower(pu.email) where u.id = uid and not pu.refunded) as bought,
      (select count(*) from public.posts where user_id = uid and not hidden) as posts,
      (select count(*) from public.follows where followee = uid) as followers,
      (select count(*) from public.post_likes l join public.posts p on p.id = l.post_id where p.user_id = uid) as likes,
      (select role from public.profiles where id = uid) as role,
      (select created_at from public.profiles where id = uid) as joined
  )
  select jsonb_build_object(
    'level', least(50, 1 + floor((s.bought * 30 + s.posts * 3 + s.followers * 2 + s.likes) / 25.0))::int,
    'list', to_jsonb(array_remove(array[
      case when s.bought >= 1 then 'buyer' end,
      case when s.bought >= 3 then 'collector' end,
      case when s.posts >= 10 then 'active' end,
      case when s.followers >= 25 then 'popular' end,
      case when s.role = 'rep' then 'rep' end,
      case when s.joined < now() - interval '1 year' then 'veteran' end], null)))
  from s
$$;

grant execute on function public.profile_info(text) to authenticated;
grant execute on function public.compat(uuid, uuid) to authenticated;
grant execute on function public.user_badges(uuid) to authenticated;
revoke all on function public.taste(uuid) from public, anon, authenticated;

create or replace function public.meet_suggestions(lim int default 30, gender_f text default '', looking_f text default '')
returns table (id uuid, username text, display_name text, avatar_url text, age int, city text, gender text, meet_looking text,
  bio text, is_verified boolean, gold boolean, score int, common text[])
language sql stable security definer set search_path = public as $$
  with me as (select public.taste(auth.uid()) t)
  select p.id, p.username, p.display_name, p.avatar_url, p.age, p.city, p.gender, p.meet_looking, p.bio, p.is_verified, p.gold,
    public.compat(auth.uid(), p.id) as score,
    array(select unnest(public.taste(p.id)) intersect select unnest((select t from me)) limit 6)
  from public.pub_profiles p
  where p.meet_enabled and p.id <> auth.uid() and public.can_social(auth.uid()) and public.can_social(p.id)
    and not public.blocked_between(auth.uid(), p.id)
    and (coalesce(gender_f, '') = '' or p.gender = gender_f)
    and (coalesce(looking_f, '') = '' or p.meet_looking = looking_f)
  order by score desc, p.gold desc, p.is_verified desc, p.created_at desc
  limit least(greatest(lim, 1), 60)
$$;
grant execute on function public.meet_suggestions(int, text, text) to authenticated;


-- ─── Avatar ve gönderi görselleri (Storage) ────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social', 'social', true, 3145728, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
drop policy if exists "social: yükle" on storage.objects;
create policy "social: yükle" on storage.objects for insert to authenticated
  with check (bucket_id = 'social' and (storage.foldername(name))[1] = auth.uid()::text and public.can_social());
drop policy if exists "social: sil" on storage.objects;
create policy "social: sil" on storage.objects for delete to authenticated
  using (bucket_id = 'social' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Canlı mesaj/bildirim için realtime
do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when others then null; end;
  begin alter publication supabase_realtime add table public.notifications; exception when others then null; end;
end $$;

-- Özellik anahtarı: topluluk
update public.site_settings set value = value || '{"community": true}'::jsonb where key = 'features' and not (value ? 'community');

-- ─── Sanal hediyeler (jetonla) ─────────────────────────────────────────────
-- Hediye jeton transferi DEĞİLDİR: gönderenin jetonu harcanır, alıcıya sadece hediye görünür. Bahis yok.
-- Küçük hediyeler için jeton kesirli olabilir (1 jeton = 1 $; çay 0,25 jeton gibi).
alter table public.token_ledger alter column delta type numeric(12,2);
drop function if exists public.my_tokens();
create or replace function public.my_tokens() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0) from public.token_ledger where lower(email) = lower(auth.jwt() ->> 'email')
$$;
grant execute on function public.my_tokens() to authenticated;

create table if not exists public.gifts (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,40}$'),
  emoji text not null,
  name jsonb not null default '{}',
  price numeric(8,2) not null check (price > 0),
  category text not null default 'fun' check (category in ('fun', 'romantic', 'special')),
  sort int not null default 100,
  active boolean not null default true
);
select public._admin_table('public.gifts', 'active');

insert into public.gifts (slug, emoji, name, price, category, sort) values
  ('cay', '🫖', '{"tr":"Çay","en":"Tea"}', 0.25, 'fun', 10),
  ('kahve', '☕', '{"tr":"Türk kahvesi","en":"Turkish coffee"}', 0.5, 'fun', 20),
  ('gazoz', '🥤', '{"tr":"Gazoz","en":"Soda"}', 0.5, 'fun', 30),
  ('simit', '🥯', '{"tr":"Simit","en":"Simit"}', 0.5, 'fun', 40),
  ('dondurma', '🍦', '{"tr":"Dondurma","en":"Ice cream"}', 1, 'fun', 50),
  ('gul', '🌹', '{"tr":"Gül","en":"Rose"}', 1, 'romantic', 60),
  ('cikolata', '🍫', '{"tr":"Çikolata","en":"Chocolate"}', 1, 'romantic', 70),
  ('kalp', '💖', '{"tr":"Kalp","en":"Heart"}', 2, 'romantic', 80),
  ('pasta', '🎂', '{"tr":"Pasta","en":"Cake"}', 3, 'fun', 90),
  ('buket', '💐', '{"tr":"Çiçek buketi","en":"Bouquet"}', 5, 'romantic', 100),
  ('ayicik', '🧸', '{"tr":"Oyuncak ayı","en":"Teddy bear"}', 10, 'romantic', 110),
  ('kupa', '🏆', '{"tr":"Şampiyon kupası","en":"Champion cup"}', 10, 'special', 120),
  ('yuzuk', '💍', '{"tr":"Yüzük","en":"Ring"}', 50, 'special', 130),
  ('tac', '👑', '{"tr":"Taç","en":"Crown"}', 100, 'special', 140)
on conflict (slug) do nothing;

create table if not exists public.gift_sends (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  gift_id uuid references public.gifts (id) on delete set null,
  emoji text not null,
  price numeric(8,2) not null,
  note text check (length(note) <= 200),
  context text not null default 'profile' check (context in ('profile', 'message', 'game', 'post')),
  created_at timestamptz not null default now()
);
create index if not exists gift_sends_recipient on public.gift_sends (recipient, created_at desc);
alter table public.gift_sends enable row level security;
drop policy if exists "hediye: oku" on public.gift_sends;
create policy "hediye: oku" on public.gift_sends for select to authenticated using (true);
drop policy if exists "hediye: yönetici" on public.gift_sends;
create policy "hediye: yönetici" on public.gift_sends for delete to authenticated using (public.is_admin());

create or replace function public.send_gift(target uuid, gift text, note text default null, ctx text default 'profile') returns numeric
language plpgsql security definer set search_path = public as $$
declare g public.gifts; me uuid := auth.uid(); em text := lower(auth.jwt() ->> 'email'); bal numeric; gid uuid := gen_random_uuid();
begin
  if coalesce((select (value->>'tokens')::boolean from public.site_settings where key = 'features'), false) is not true then raise exception 'TOKENS_OFF'; end if;
  if me is null or not public.can_social(me) or not public.can_social(target) or target = me then raise exception 'FORBIDDEN'; end if;
  if public.blocked_between(me, target) then raise exception 'BLOCKED'; end if;
  select * into g from public.gifts where slug = gift and active;
  if g.id is null then raise exception 'NO_GIFT'; end if;
  perform pg_advisory_xact_lock(hashtext(em));
  select coalesce(sum(delta), 0) into bal from public.token_ledger where lower(email) = em;
  if bal < g.price then raise exception 'NO_TOKENS'; end if;
  insert into public.token_ledger (email, delta, reason, sale_id, note) values (em, -g.price, 'gift', gid::text, g.slug);
  insert into public.gift_sends (id, sender, recipient, gift_id, emoji, price, note, context)
    values (gid, me, target, g.id, g.emoji, g.price, left(nullif(trim(note), ''), 200), coalesce(ctx, 'profile'));
  perform public.notify(target, 'gift', me, gid::text, g.emoji || ' ' || coalesce(g.name->>'tr', g.slug));
  return bal - g.price;
end $$;
grant execute on function public.send_gift(uuid, text, text, text) to authenticated;
