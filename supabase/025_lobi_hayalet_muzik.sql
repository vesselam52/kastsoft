-- KastSoft 025: Lobi (boş sandalyeye otur), yönetici hayalet izleme (tüm eller), masa müziği ayarı.

-- 1) Belirli bir sandalyeye otur (bekleyen masada; boş ya da bot sandalye)
create or replace function public.game_sit(r uuid, seat int) returns int
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; n int; cur int; p public.game_players;
begin
  if not public.can_social() then raise exception 'FORBIDDEN'; end if;
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NO_ROOM'; end if;
  select gp.seat into cur from public.game_players gp where gp.room_id = r and gp.user_id = auth.uid();
  if cur is not null then return public.game_join(r); end if;
  if rm.status <> 'waiting' then raise exception 'STARTED'; end if;
  n := public._seats(rm.game);
  if seat < 0 or seat >= n then raise exception 'BAD_SEAT'; end if;
  if exists (select 1 from public.game_players gp join public.blocks b on (b.blocker = gp.user_id and b.blocked = auth.uid()) or (b.blocked = gp.user_id and b.blocker = auth.uid()) where gp.room_id = r) then
    raise exception 'BLOCKED';
  end if;
  select * into p from public.game_players gp where gp.room_id = r and gp.seat = game_sit.seat;
  if p.room_id is not null and not p.is_bot then raise exception 'FULL'; end if;
  if p.room_id is not null then delete from public.game_players gp where gp.room_id = r and gp.seat = game_sit.seat; end if;
  insert into public.game_players (room_id, seat, user_id) values (r, game_sit.seat, auth.uid());
  update public.game_rooms set updated_at = now(), version = version + 1 where id = r;
  return game_sit.seat;
end $$;
grant execute on function public.game_sit(uuid, int) to authenticated;

-- 2) Yönetici hayalet izleme: tüm ellerin içeriği (yalnız yönetici; masada görünmez)
create or replace function public.admin_hands(r uuid) returns table (seat int, hand text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select h.seat, h.hand from public.game_hands h where h.room_id = r order by h.seat;
end $$;
grant execute on function public.admin_hands(uuid) to authenticated;

-- 3) Ayarlara masa müziği (music: kanal adı ya da '' kapalı)
create or replace function public.game_music(r uuid, ch text) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NOT_FOUND'; end if;
  if rm.host is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  if coalesce(ch, '') not in ('', 'lofi', 'kahve', 'chill', 'piyano') then raise exception 'BAD'; end if;
  update public.game_rooms set settings = coalesce(settings, '{}') || jsonb_build_object('music', coalesce(ch, '')),
    version = version + 1, updated_at = now() where id = r;
end $$;
grant execute on function public.game_music(uuid, text) to authenticated;
select 'ok';
