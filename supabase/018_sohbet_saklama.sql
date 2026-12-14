-- KastSoft 018: Oyun/sohbet odası yazışmaları 1 hafta saklanır (şikayet ve taciz incelemesi için), sonra kendiliğinden silinir.

-- 1) Oda silinse de yazışma 1 hafta kalsın: oda bağını kopar, oyunu ve odayı not et
alter table public.game_chat drop constraint if exists game_chat_room_id_fkey;
alter table public.game_chat add column if not exists game text;
create index if not exists game_chat_created on public.game_chat (created_at);
update public.game_chat ch set game = r.game from public.game_rooms r where r.id = ch.room_id and ch.game is null;

create or replace function public.game_chat_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.game is null then select game into new.game from public.game_rooms where id = new.room_id; end if;
  return new;
end $$;
drop trigger if exists game_chat_fill on public.game_chat;
create trigger game_chat_fill before insert on public.game_chat for each row execute function public.game_chat_fill();

-- Oyuncular yalnızca hâlâ var olan odanın sohbetini görür; eski yazışmaları sadece yönetici görür
drop policy if exists "sohbet: oku" on public.game_chat;
create policy "sohbet: oku" on public.game_chat for select to authenticated
  using (public.is_admin() or exists (select 1 from public.game_rooms r where r.id = game_chat.room_id));

-- 2) Temizlik: 7 günden eski sohbet satırları silinir (aşağıdaki chat_cleanup, şikayet açıksa çevresini korur)
create or replace function public.game_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.game_rooms where (status = 'waiting' and updated_at < now() - interval '2 hours')
    or (status = 'playing' and updated_at < now() - interval '1 day') or (status = 'finished' and updated_at < now() - interval '3 days');
  if random() < 0.1 then perform public.chat_cleanup(); end if;
  if random() < 0.02 then perform public.guest_cleanup(); end if;
end $$;
grant execute on function public.game_cleanup() to authenticated;

-- 3) Sohbet mesajı şikayet edilebilsin
alter table public.reports drop constraint if exists reports_target_kind_check;
alter table public.reports add constraint reports_target_kind_check check (target_kind in ('user', 'post', 'comment', 'message', 'group', 'chat'));

-- Şikayet edilen sohbet satırı 7 gün dolsa da şikayet açıkken silinmesin
create or replace function public.chat_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.game_chat ch where ch.created_at < now() - interval '7 days'
    and not exists (select 1 from public.reports rp where rp.target_kind = 'chat' and rp.status = 'open'
      and rp.target_id in (select x.id::text from public.game_chat x where x.room_id = ch.room_id
        and x.created_at between ch.created_at - interval '1 hour' and ch.created_at + interval '1 hour'));
$$;

-- admin_reports: sohbet şikayetinde mesajın metni
do $$
declare d text;
begin
  d := pg_get_functiondef('public.admin_reports(text)'::regprocedure);
  if position('''chat''' in d) = 0 then
    d := replace(d, $r$when 'message' then (select body from public.messages where messages.id::text = r.target_id)$r$,
      $r$when 'message' then (select body from public.messages where messages.id::text = r.target_id)
      when 'chat' then (select body from public.game_chat where game_chat.id::text = r.target_id)$r$);
    execute d;
  end if;
end $$;

-- Yönetici: şikayet edilen sohbet mesajının çevresindeki konuşma (aynı oda, ±1 saat)
create or replace function public.admin_chat_context(report uuid)
returns table (id bigint, username text, body text, created_at timestamptz, game text, reported boolean)
language plpgsql stable security definer set search_path = public as $$
declare rp public.reports; m public.game_chat;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into rp from public.reports where reports.id = report;
  if rp.target_kind <> 'chat' then return; end if;
  select * into m from public.game_chat where game_chat.id::text = rp.target_id;
  if m.id is null then return; end if;
  return query
  select x.id, p.username, x.body, x.created_at, x.game, x.id = m.id
  from public.game_chat x left join public.profiles p on p.id = x.user_id
  where x.room_id = m.room_id and x.created_at between m.created_at - interval '1 hour' and m.created_at + interval '1 hour'
  order by x.id limit 200;
end $$;
grant execute on function public.admin_chat_context(uuid) to authenticated;

-- moderate(): sohbet mesajını silme
do $$
declare d text;
begin
  d := pg_get_functiondef('public.moderate(uuid,text,text)'::regprocedure);
  if position('game_chat' in d) = 0 then
    d := replace(d, $r$elsif r.target_kind = 'message' then delete from public.messages where id::text = r.target_id;$r$,
      $r$elsif r.target_kind = 'message' then delete from public.messages where id::text = r.target_id;
    elsif r.target_kind = 'chat' then delete from public.game_chat where id::text = r.target_id;$r$);
    execute d;
  end if;
end $$;

-- 4) KVKK ve topluluk kurallarına saklama süresi
update public.pages set body = jsonb_build_object(
  'tr', coalesce(body->>'tr', '') || E'\n\n## Oyun ve sohbet odası yazışmaları\nOyun ve sohbet odalarındaki yazışmalar, şikayet ve taciz gibi durumları inceleyebilmek için **7 gün** saklanır, sonra kendiliğinden silinir. Şikayet edilen bir yazışma, inceleme bitene kadar saklanabilir.',
  'en', coalesce(body->>'en', '') || E'\n\n## Game and chat room messages\nMessages in game and chat rooms are kept for **7 days** so that reports such as harassment can be reviewed, and are then deleted automatically. A reported conversation may be kept until the review is finished.')
where slug in ('kvkk', 'community') and position('7 gün' in coalesce(body->>'tr', '')) = 0;

select (select count(*) from public.pages where slug in ('kvkk','community') and body->>'tr' like '%7 gün%') as pages,
  position('''chat''' in pg_get_functiondef('public.admin_reports(text)'::regprocedure)) > 0 as rep,
  position('game_chat' in pg_get_functiondef('public.moderate(uuid,text,text)'::regprocedure)) > 0 as mod,
  (select count(*) from public.game_chat) as chats;
