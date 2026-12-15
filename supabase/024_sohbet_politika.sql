-- KastSoft 024: game_chat politikalarındaki sonsuz döngü düzeltmesi.
-- Politikalar tabloyu kendi içinden sorguluyordu; kontroller security definer fonksiyonlara taşındı.
create or replace function public._chat_recent(u uuid) returns int
language sql security definer stable set search_path = public as $$
  select count(*)::int from public.game_chat where user_id = u and created_at > now() - interval '1 minute' $$;
create or replace function public._room_exists(r uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.game_rooms where id = r) $$;
create or replace function public._in_room(r uuid, u uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.game_players where room_id = r and user_id = u) $$;

drop policy if exists "sohbet: oku" on public.game_chat;
create policy "sohbet: oku" on public.game_chat for select to authenticated
  using (public.is_admin() or public._room_exists(room_id));
drop policy if exists "sohbet: yaz" on public.game_chat;
create policy "sohbet: yaz" on public.game_chat for insert to authenticated with check (user_id = auth.uid() and public.can_social()
  and public._in_room(room_id, auth.uid()) and public._chat_recent(auth.uid()) < 20);
select policyname, cmd from pg_policies where tablename = 'game_chat';
