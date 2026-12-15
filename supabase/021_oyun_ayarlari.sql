-- KastSoft 021: Masadan kalkmadan oyun ayarları (ev sahibi). Oyun sürerken el/puan sayısı da güncellenir.
create or replace function public.game_settings(r uuid, s jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; n int; st jsonb;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NOT_FOUND'; end if;
  if rm.host is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  n := least(greatest(coalesce((s ->> 'rounds')::int, 1), 1), 20);
  st := rm.state;
  if rm.status = 'playing' and st is not null then
    if rm.game in ('okey', 'batak') and st ? 'rounds' then
      st := st || jsonb_build_object('rounds', greatest(n, coalesce((st ->> 'round')::int, 1)));
    elsif rm.game = 'tavla' and st ? 'target' then
      st := st || jsonb_build_object('target', greatest(n, coalesce((select max(x::int) from jsonb_array_elements_text(st -> 'totals') x), 0) + 1));
    end if;
  end if;
  update public.game_rooms set settings = coalesce(settings, '{}') || jsonb_build_object('rounds', n), state = st,
    version = version + 1, updated_at = now() where id = r;
end $$;
grant execute on function public.game_settings(uuid, jsonb) to authenticated;
select 'ok';
