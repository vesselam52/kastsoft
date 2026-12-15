-- KastSoft 026: Masa müziği YouTube'dan çalar (siteye dosya yüklenmez). music = 'v:<video id>' ya da 'l:<liste id>' ya da '' (kapalı).
create or replace function public.game_music(r uuid, ch text) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NOT_FOUND'; end if;
  if rm.host is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  if coalesce(ch, '') <> '' and ch !~ '^(v:[A-Za-z0-9_-]{11}|l:[A-Za-z0-9_-]{10,64})$' then raise exception 'BAD'; end if;
  update public.game_rooms set settings = coalesce(settings, '{}') || jsonb_build_object('music', coalesce(ch, ''), 'musicAt', (extract(epoch from now()) * 1000)::bigint),
    version = version + 1 where id = r;
end $$;
grant execute on function public.game_music(uuid, text) to authenticated;
select 'ok';
