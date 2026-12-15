-- KastSoft 023: Okey düşme usulü. Ayarlara "her parti kaç sayıdan düşsün" (start, 5–20) eklendi.
create or replace function public.game_settings(r uuid, s jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; n int; op int; sp int; st jsonb; extra jsonb := '{}'; d int;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NOT_FOUND'; end if;
  if rm.host is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  n := least(greatest(coalesce((s ->> 'rounds')::int, 1), 1), 20);
  if s ? 'okeyPts' then op := least(greatest((s ->> 'okeyPts')::int, 2), 10); extra := extra || jsonb_build_object('okeyPts', op); end if;
  if s ? 'start' then sp := least(greatest((s ->> 'start')::int, 5), 20); extra := extra || jsonb_build_object('start', sp); end if;
  st := rm.state;
  if rm.status = 'playing' and st is not null then
    if rm.game in ('okey', 'batak') and st ? 'rounds' then
      st := st || jsonb_build_object('rounds', greatest(n, coalesce((st ->> 'parti')::int, (st ->> 'round')::int, 1)));
    elsif rm.game = 'tavla' and st ? 'target' then
      st := st || jsonb_build_object('target', greatest(n, coalesce((select max(x::int) from jsonb_array_elements_text(st -> 'totals') x), 0) + 1));
    end if;
    if rm.game = 'okey' and op is not null then st := st || jsonb_build_object('okeyPts', op); end if;
    if rm.game = 'okey' and sp is not null and st ? 'totals' then
      d := sp - coalesce((st ->> 'start')::int, 20);
      st := st || jsonb_build_object('start', sp, 'totals',
        (select jsonb_agg(greatest(1, x::int + d) order by i) from jsonb_array_elements_text(st -> 'totals') with ordinality t(x, i)));
    end if;
  end if;
  update public.game_rooms set settings = coalesce(settings, '{}') || jsonb_build_object('rounds', n) || extra, state = st,
    version = version + 1, updated_at = now() where id = r;
end $$;
select 'ok';
