-- KastSoft 4. aşama: moderasyon (şikayetler) ve hatırlatmalar. Tekrar çalıştırmak güvenlidir.

-- Tek post için akış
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

-- Yönetici: şikayet üzerine işlem
-- act: hide (içeriği gizle), unhide, delete (içeriği sil), block (kişiyi engelle), unblock, resolve, dismiss
create or replace function public.moderate(report uuid, act text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reports;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.reports where id = report;
  if r.id is null then raise exception 'NOT_FOUND'; end if;
  if act in ('hide', 'unhide') then
    if r.target_kind = 'post' then update public.posts set hidden = (act = 'hide') where id::text = r.target_id;
    elsif r.target_kind = 'comment' then update public.comments set hidden = (act = 'hide') where id::text = r.target_id;
    elsif r.target_kind = 'group' then update public.groups set hidden = (act = 'hide') where id::text = r.target_id;
    elsif r.target_kind = 'user' then update public.social_profiles set bio = null, avatar_url = null where user_id::text = r.target_id; end if;
  elsif act = 'delete' then
    if r.target_kind = 'post' then delete from public.posts where id::text = r.target_id;
    elsif r.target_kind = 'comment' then delete from public.comments where id::text = r.target_id;
    elsif r.target_kind = 'message' then delete from public.messages where id::text = r.target_id;
    elsif r.target_kind = 'group' then delete from public.groups where id::text = r.target_id; end if;
  elsif act in ('block', 'unblock') then
    update public.profiles set is_blocked = (act = 'block') where id = r.target_user and role <> 'admin';
  end if;
  update public.reports set
    status = case when act = 'dismiss' then 'dismissed' when act in ('unhide', 'unblock') then status else 'resolved' end,
    resolved_at = case when act in ('unhide', 'unblock') then resolved_at else now() end,
    admin_note = coalesce(nullif(trim(note), ''), admin_note)
  where id = report;
  -- Aynı içerik için açık diğer şikayetleri de kapat
  if act in ('hide', 'delete', 'block') then
    update public.reports set status = 'resolved', resolved_at = now()
    where status = 'open' and ((target_kind = r.target_kind and target_id = r.target_id) or (act = 'block' and target_user = r.target_user));
  end if;
end $$;
grant execute on function public.moderate(uuid, text, text) to authenticated;

-- Topluluk istatistikleri (yönetici)
create or replace function public.community_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then return null; end if;
  return json_build_object(
    'posts', (select count(*) from public.posts), 'posts_7d', (select count(*) from public.posts where created_at > now() - interval '7 days'),
    'comments', (select count(*) from public.comments), 'messages_7d', (select count(*) from public.messages where created_at > now() - interval '7 days'),
    'groups', (select count(*) from public.groups), 'meet', (select count(*) from public.social_profiles where meet_enabled),
    'friendships', (select count(*) from public.friendships where status = 'accepted'), 'follows', (select count(*) from public.follows),
    'gifts', (select count(*) from public.gift_sends), 'gift_tokens', (select coalesce(sum(price), 0) from public.gift_sends),
    'reports_open', (select count(*) from public.reports where status = 'open'));
end $$;
grant execute on function public.community_stats() to authenticated;

-- Hatırlatmalara açık şikayetler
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
    'reports', (select count(*) from public.reports where status = 'open')
  );
end $$;
grant execute on function public.admin_reminders() to authenticated;
