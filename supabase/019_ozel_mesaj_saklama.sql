-- KastSoft 019: Özel mesajlar da 7 gün saklanır, sonra kendiliğinden silinir.
-- Şikayet açıkken o iki kişi arasındaki konuşma silinmez; yönetici şikayet edilen mesajı çevresiyle görür.

create index if not exists messages_created on public.messages (created_at);

create or replace function public.chat_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  -- oyun/sohbet odası
  delete from public.game_chat ch where ch.created_at < now() - interval '7 days'
    and not exists (select 1 from public.reports rp where rp.target_kind = 'chat' and rp.status = 'open'
      and rp.target_id in (select x.id::text from public.game_chat x where x.room_id = ch.room_id
        and x.created_at between ch.created_at - interval '1 hour' and ch.created_at + interval '1 hour'));
  -- özel mesajlar (şikayet açık olan ikili korunur)
  delete from public.messages m where m.created_at < now() - interval '7 days'
    and not exists (select 1 from public.reports rp join public.messages x on x.id::text = rp.target_id
      where rp.target_kind = 'message' and rp.status = 'open'
        and least(x.sender, x.recipient) = least(m.sender, m.recipient) and greatest(x.sender, x.recipient) = greatest(m.sender, m.recipient));
end $$;

-- Yönetici: şikayet edilen mesajın çevresi (oda: aynı oda ±1 saat; özel mesaj: aynı iki kişi ±1 saat)
drop function if exists public.admin_chat_context(uuid);
create or replace function public.admin_chat_context(report uuid)
returns table (id text, username text, body text, created_at timestamptz, game text, reported boolean)
language plpgsql stable security definer set search_path = public as $$
declare rp public.reports; m public.game_chat; pm public.messages;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into rp from public.reports where reports.id = report;
  if rp.target_kind = 'chat' then
    select * into m from public.game_chat where game_chat.id::text = rp.target_id;
    if m.id is null then return; end if;
    return query
    select x.id::text, p.username, x.body, x.created_at, x.game, x.id = m.id
    from public.game_chat x left join public.profiles p on p.id = x.user_id
    where x.room_id = m.room_id and x.created_at between m.created_at - interval '1 hour' and m.created_at + interval '1 hour'
    order by x.id limit 200;
  elsif rp.target_kind = 'message' then
    select * into pm from public.messages where messages.id::text = rp.target_id;
    if pm.id is null then return; end if;
    return query
    select x.id::text, p.username, x.body, x.created_at, null::text, x.id = pm.id
    from public.messages x left join public.profiles p on p.id = x.sender
    where least(x.sender, x.recipient) = least(pm.sender, pm.recipient) and greatest(x.sender, x.recipient) = greatest(pm.sender, pm.recipient)
      and x.created_at between pm.created_at - interval '1 hour' and pm.created_at + interval '1 hour'
    order by x.created_at limit 200;
  end if;
end $$;
grant execute on function public.admin_chat_context(uuid) to authenticated;

-- Metinler: özel mesajları da kapsasın
update public.pages set body = jsonb_build_object(
  'tr', replace(body->>'tr', E'## Oyun ve sohbet odası yazışmaları\nOyun ve sohbet odalarındaki yazışmalar',
    E'## Yazışmaların saklanması\nOyun ve sohbet odalarındaki yazışmalar ile kişiler arası özel mesajlar'),
  'en', replace(body->>'en', E'## Game and chat room messages\nMessages in game and chat rooms',
    E'## How long messages are kept\nMessages in game and chat rooms and private messages between members'))
where slug in ('kvkk', 'community');

select (select count(*) from public.pages where slug in ('kvkk','community') and body->>'tr' like '%özel mesajlar%7 gün%') as pages,
  (select count(*) from public.messages where created_at < now() - interval '7 days') as old_dms;
