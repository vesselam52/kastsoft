-- KastSoft 5. aşama: Oyunlar (okey, batak, tavla, satranç)
-- Online odalar, davet kodu, rastgele eşleşme, bot, sohbet, skor tablosu, turnuva.
-- KURAL: Bahis yok. Jeton oyunlarda kazanılmaz/kaybedilmez; sadece hediye olarak kullanılır.
-- Tekrar çalıştırmak güvenlidir.

-- ─── Oyun kataloğu (panelden yönetilir) ────────────────────────────────────
create table if not exists public.games (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name jsonb not null default '{}',
  description jsonb not null default '{}',
  icon text not null default '🎲',
  seats int not null default 2 check (seats between 2 and 4),
  bots boolean not null default true,          -- boş yerlere bot oturabilir mi
  turn_seconds int not null default 60 check (turn_seconds between 15 and 600),
  active boolean not null default true,
  sort int not null default 100
);
select public._admin_table('public.games', 'active');
insert into public.games (slug, name, description, icon, seats, sort) values
  ('okey', '{"tr":"Okey","en":"Okey"}', '{"tr":"101 taşla klasik okey. 4 kişi, perlerini diz ve ilk bitiren sen ol.","en":"Classic Turkish rummy with 106 tiles. 4 players, arrange your sets and finish first."}', '🀄', 4, 10),
  ('batak', '{"tr":"Batak","en":"Batak"}', '{"tr":"İhaleli batak. 4 kişi, 52 kart; ihaleyi al, kozu seç, eli topla.","en":"Bidding trick-taking card game. 4 players, 52 cards; win the bid, pick trumps, take tricks."}', '🃏', 4, 20),
  ('tavla', '{"tr":"Tavla","en":"Backgammon"}', '{"tr":"Klasik tavla. 2 kişi, zarlar sunucuda atılır.","en":"Classic backgammon. 2 players, dice are rolled on the server."}', '🎲', 2, 30),
  ('satranc', '{"tr":"Satranç","en":"Chess"}', '{"tr":"Klasik satranç. 2 kişi, rok, geçerken alma ve terfi dahil.","en":"Classic chess. 2 players, castling, en passant and promotion included."}', '♟️', 2, 40)
on conflict (slug) do nothing;

-- ─── Odalar ────────────────────────────────────────────────────────────────
create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  game text not null references public.games (slug) on delete cascade,
  code text unique not null,                    -- davet kodu
  host uuid references public.profiles (id) on delete set null,
  is_private boolean not null default false,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  settings jsonb not null default '{}',
  state jsonb not null default '{}',            -- herkese açık oyun durumu
  turn int not null default 0,
  version int not null default 0,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists game_rooms_open on public.game_rooms (game, status, is_private, created_at desc);
alter table public.game_rooms enable row level security;
drop policy if exists "oda: oku" on public.game_rooms;
create policy "oda: oku" on public.game_rooms for select to authenticated using (true);
drop policy if exists "oda: yönetici" on public.game_rooms;
create policy "oda: yönetici" on public.game_rooms for delete to authenticated using (public.is_admin());

create table if not exists public.game_players (
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  seat int not null check (seat between 0 and 3),
  user_id uuid references public.profiles (id) on delete set null,   -- null = bot
  is_bot boolean not null default false,
  left_game boolean not null default false,     -- oyundan çıktı / süre aşımı, yerine bot oynar
  bot_owner uuid references public.profiles (id) on delete set null, -- botu kimin tarayıcısı oynatıyor
  score int not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_id, seat)
);
create unique index if not exists game_players_user on public.game_players (room_id, user_id) where user_id is not null;
alter table public.game_players enable row level security;
drop policy if exists "oyuncu: oku" on public.game_players;
create policy "oyuncu: oku" on public.game_players for select to authenticated using (true);

-- Gizli: deste (kimse okuyamaz)
create table if not exists public.game_secret (
  room_id uuid primary key references public.game_rooms (id) on delete cascade,
  deck text[] not null default '{}'
);
alter table public.game_secret enable row level security;

-- Eller: sadece sahibi (ya da botu oynatan) görür
create table if not exists public.game_hands (
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  seat int not null,
  hand text[] not null default '{}',
  primary key (room_id, seat)
);
alter table public.game_hands enable row level security;

create or replace function public.controls_seat(r uuid, s int, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.game_players p where p.room_id = r and p.seat = s
    and ((p.user_id = uid and not p.left_game and not p.is_bot) or ((p.is_bot or p.left_game) and p.bot_owner = uid)))
$$;
drop policy if exists "el: kendi" on public.game_hands;
create policy "el: kendi" on public.game_hands for select to authenticated using (public.controls_seat(room_id, seat));

-- Oyun içi sohbet
create table if not exists public.game_chat (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists game_chat_room on public.game_chat (room_id, id);
alter table public.game_chat enable row level security;
drop policy if exists "sohbet: oku" on public.game_chat;
create policy "sohbet: oku" on public.game_chat for select to authenticated using (true);
drop policy if exists "sohbet: yaz" on public.game_chat;
create policy "sohbet: yaz" on public.game_chat for insert to authenticated with check (user_id = auth.uid() and public.can_social()
  and exists (select 1 from public.game_players p where p.room_id = game_chat.room_id and p.user_id = auth.uid())
  and (select count(*) from public.game_chat x where x.user_id = auth.uid() and x.created_at > now() - interval '1 minute') < 20);
drop policy if exists "sohbet: yönetici" on public.game_chat;
create policy "sohbet: yönetici" on public.game_chat for delete to authenticated using (public.is_admin());

-- Sonuçlar (skor tablosu kaynağı). Sadece sunucu yazar.
create table if not exists public.game_results (
  id bigint generated always as identity primary key,
  room_id uuid references public.game_rooms (id) on delete set null,
  game text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  result text not null check (result in ('win', 'loss', 'draw')),
  points int not null default 0,
  created_at timestamptz not null default now(),
  unique (room_id, user_id)
);
create index if not exists game_results_game on public.game_results (game, created_at desc);
create index if not exists game_results_user on public.game_results (user_id);
alter table public.game_results enable row level security;
drop policy if exists "sonuç: oku" on public.game_results;
create policy "sonuç: oku" on public.game_results for select to authenticated using (true);
drop policy if exists "sonuç: yönetici" on public.game_results;
create policy "sonuç: yönetici" on public.game_results for delete to authenticated using (public.is_admin());

-- Turnuvalar (dönemsel: belirlenen tarihler arasında en çok puan toplayan kazanır; giriş ücretsiz)
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  game text not null references public.games (slug) on delete cascade,
  title jsonb not null default '{}',
  description jsonb not null default '{}',
  prize jsonb not null default '{}',            -- ör. "1 ay Gold" (ödülü yönetici verir; bahis yok)
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default (now() + interval '7 days'),
  min_games int not null default 3,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
select public._admin_table('public.tournaments', 'active');

-- ─── Yardımcılar ───────────────────────────────────────────────────────────
create or replace function public._room_code() returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6)
$$;

create or replace function public._seats(g text) returns int language sql stable as $$ select seats from public.games where slug = g $$;

create or replace function public._shuffle(a text[]) returns text[] language sql volatile as $$
  select coalesce(array_agg(x order by random()), '{}') from unnest(a) x
$$;

create or replace function public._remove_items(hand text[], items text[]) returns text[]
language plpgsql immutable as $$
declare x text; i int;
begin
  foreach x in array coalesce(items, '{}') loop
    i := array_position(hand, x);
    if i is null then raise exception 'NOT_IN_HAND'; end if;
    hand := hand[1:i-1] || hand[i+1:];
  end loop;
  return hand;
end $$;

-- Dağıtım: kart/taş oyunlarında el ve deste sunucuda karılır
create or replace function public._deal(r uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; deck text[] := '{}'; n int; s int; ind text; c text; v int; dealer int;
begin
  select * into rm from public.game_rooms where id = r;
  n := public._seats(rm.game);
  delete from public.game_hands where room_id = r;
  if rm.game = 'batak' then
    foreach c in array array['S','H','D','C'] loop for v in 2..14 loop deck := deck || (c || v); end loop; end loop;
    deck := public._shuffle(deck);
    for s in 0..3 loop insert into public.game_hands values (r, s, deck[s*13+1 : s*13+13]); end loop;
    return '{}'::jsonb;
  elsif rm.game = 'okey' then
    foreach c in array array['r','y','b','k'] loop for v in 1..13 loop deck := deck || (c || v) || (c || v); end loop; end loop;
    deck := public._shuffle(deck || array['j','j']);
    -- gösterge: sahte okey olmayan ilk taş
    ind := (select x from unnest(deck) x where x <> 'j' limit 1);
    deck := public._remove_items(deck, array[ind]);
    dealer := rm.turn;
    for s in 0..3 loop
      insert into public.game_hands values (r, s, deck[1 : case when s = dealer then 15 else 14 end]);
      deck := deck[case when s = dealer then 16 else 15 end :];
    end loop;
    insert into public.game_secret values (r, deck) on conflict (room_id) do update set deck = excluded.deck;
    return jsonb_build_object('indicator', ind, 'deck_count', array_length(deck, 1));
  end if;
  return '{}'::jsonb;
end $$;
revoke all on function public._deal(uuid) from public, anon, authenticated;

-- Eski/terk edilmiş odaları temizle (oda açılırken çağrılır)
create or replace function public.game_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.game_rooms where (status = 'waiting' and updated_at < now() - interval '2 hours')
    or (status = 'playing' and updated_at < now() - interval '1 day') or (status = 'finished' and updated_at < now() - interval '3 days');
$$;
grant execute on function public.game_cleanup() to authenticated;

-- ─── Oda işlemleri ─────────────────────────────────────────────────────────
create or replace function public.game_create(g text, priv boolean default false, opts jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid; cd text;
begin
  if not public.can_social() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.games where slug = g and active) then raise exception 'NO_GAME'; end if;
  perform public.game_cleanup();
  loop cd := public._room_code(); exit when not exists (select 1 from public.game_rooms x where x.code = cd); end loop;
  insert into public.game_rooms (game, code, host, is_private, settings) values (g, cd, auth.uid(), priv, coalesce(opts, '{}')) returning id into r;
  insert into public.game_players (room_id, seat, user_id) values (r, 0, auth.uid());
  return r;
end $$;

create or replace function public.game_join(r uuid) returns int
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s int; n int;
begin
  if not public.can_social() then raise exception 'FORBIDDEN'; end if;
  select * into rm from public.game_rooms where id = r for update;
  if rm.id is null then raise exception 'NO_ROOM'; end if;
  select seat into s from public.game_players where room_id = r and user_id = auth.uid();
  if s is not null then
    -- geri dönen oyuncu: botu geri al
    update public.game_players set left_game = false, bot_owner = null where room_id = r and seat = s;
    return s;
  end if;
  if rm.status <> 'waiting' then raise exception 'STARTED'; end if;
  if exists (select 1 from public.game_players p join public.blocks b on (b.blocker = p.user_id and b.blocked = auth.uid()) or (b.blocked = p.user_id and b.blocker = auth.uid()) where p.room_id = r) then
    raise exception 'BLOCKED';
  end if;
  n := public._seats(rm.game);
  select min(x) into s from generate_series(0, n - 1) x where not exists (select 1 from public.game_players where room_id = r and seat = x);
  if s is null then raise exception 'FULL'; end if;
  insert into public.game_players (room_id, seat, user_id) values (r, s, auth.uid());
  update public.game_rooms set updated_at = now(), version = version + 1 where id = r;
  return s;
end $$;

create or replace function public.game_join_code(c text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  select id into r from public.game_rooms where code = upper(trim(c)) and status <> 'finished';
  if r is null then raise exception 'NO_ROOM'; end if;
  perform public.game_join(r);
  return r;
end $$;

-- Rastgele eşleşme: açık bekleyen oda varsa katıl, yoksa yeni oda aç
create or replace function public.game_quick(g text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  select rm.id into r from public.game_rooms rm
  where rm.game = g and rm.status = 'waiting' and not rm.is_private and rm.updated_at > now() - interval '10 minutes'
    and (select count(*) from public.game_players p where p.room_id = rm.id) < public._seats(g)
    and not exists (select 1 from public.game_players p where p.room_id = rm.id and p.user_id = auth.uid())
    and not exists (select 1 from public.game_players p join public.blocks b on (b.blocker = p.user_id and b.blocked = auth.uid()) or (b.blocked = p.user_id and b.blocker = auth.uid()) where p.room_id = rm.id)
  order by rm.created_at limit 1;
  if r is null then return public.game_create(g, false, '{}'); end if;
  perform public.game_join(r);
  return r;
end $$;

create or replace function public.game_bot(r uuid, add boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s int; n int;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.host is distinct from auth.uid() or rm.status <> 'waiting' then raise exception 'FORBIDDEN'; end if;
  if not (select bots from public.games where slug = rm.game) then raise exception 'NO_BOTS'; end if;
  n := public._seats(rm.game);
  if add then
    select min(x) into s from generate_series(0, n - 1) x where not exists (select 1 from public.game_players where room_id = r and seat = x);
    if s is null then raise exception 'FULL'; end if;
    insert into public.game_players (room_id, seat, is_bot, bot_owner) values (r, s, true, auth.uid());
  else
    delete from public.game_players where room_id = r and seat = (select max(seat) from public.game_players where room_id = r and is_bot);
  end if;
  update public.game_rooms set updated_at = now(), version = version + 1 where id = r;
end $$;

create or replace function public.game_leave(r uuid) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; me int; heir uuid;
begin
  select * into rm from public.game_rooms where id = r for update;
  select seat into me from public.game_players where room_id = r and user_id = auth.uid();
  if me is null then return; end if;
  select user_id into heir from public.game_players where room_id = r and user_id is not null and user_id <> auth.uid() and not left_game order by seat limit 1;
  if rm.status = 'waiting' then
    delete from public.game_players where room_id = r and seat = me;
    if heir is null then delete from public.game_rooms where id = r; return; end if;
  elsif rm.status = 'playing' then
    update public.game_players set left_game = true, bot_owner = heir where room_id = r and seat = me;
    if heir is null then update public.game_rooms set status = 'finished', result = jsonb_build_object('abandoned', true) where id = r; end if;
  end if;
  -- botların sahibi ayrılırsa botları devral
  update public.game_players set bot_owner = heir where room_id = r and bot_owner = auth.uid();
  update public.game_rooms set host = case when host = auth.uid() then heir else host end, updated_at = now(), version = version + 1 where id = r;
end $$;

-- Başlat: ev sahibi, yerler dolu olmalı. İlk oynayan rastgele seçilir.
create or replace function public.game_start(r uuid, init jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; n int; first int; extra jsonb;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.host is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  if rm.status = 'playing' then raise exception 'STARTED'; end if;
  n := public._seats(rm.game);
  if (select count(*) from public.game_players where room_id = r) < n then raise exception 'NOT_FULL'; end if;
  if not exists (select 1 from public.game_players where room_id = r and user_id is not null and not is_bot) then raise exception 'FORBIDDEN'; end if;
  first := floor(random() * n)::int;
  update public.game_players set score = 0 where room_id = r;
  update public.game_rooms set status = 'playing', turn = first, result = null where id = r;
  extra := public._deal(r);
  update public.game_rooms set state = coalesce(init, '{}') || extra || jsonb_build_object('first', first, 'dealer', first, 'round', 1),
    version = version + 1, updated_at = now() where id = r;
end $$;

-- Yeni el (batak/okey çok elli oyun): sırası gelen ya da ev sahibi
create or replace function public.game_redeal(r uuid, ver int, init jsonb, next_turn int) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; extra jsonb;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.status <> 'playing' or rm.version <> ver then raise exception 'STALE'; end if;
  if not (public.controls_seat(r, rm.turn) or rm.host = auth.uid()) then raise exception 'FORBIDDEN'; end if;
  update public.game_rooms set turn = next_turn where id = r;
  extra := public._deal(r);
  update public.game_rooms set state = init || extra, version = version + 1, updated_at = now() where id = r;
end $$;

-- Hamle: sırası gelen koltuk. played = elden çıkan kart/taşlar (sunucu elde olduklarını kontrol eder).
-- finish verilirse oyun biter: [{"seat":0,"result":"win","points":3}, ...]
create or replace function public.game_move(r uuid, ver int, new_state jsonb, next_turn int, played text[] default '{}', finish jsonb default null, scores jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; h text[]; x jsonb;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.status <> 'playing' then raise exception 'NOT_PLAYING'; end if;
  if rm.version <> ver then raise exception 'STALE'; end if;
  if not public.controls_seat(r, rm.turn) then raise exception 'NOT_YOUR_TURN'; end if;
  if next_turn < 0 or next_turn >= public._seats(rm.game) then raise exception 'BAD_TURN'; end if;
  if coalesce(array_length(played, 1), 0) > 0 then
    select hand into h from public.game_hands where room_id = r and seat = rm.turn;
    update public.game_hands set hand = public._remove_items(h, played) where room_id = r and seat = rm.turn;
  end if;
  if scores is not null then
    for x in select * from jsonb_array_elements(scores) loop
      update public.game_players set score = (x ->> 'score')::int where room_id = r and seat = (x ->> 'seat')::int;
    end loop;
  end if;
  update public.game_rooms set state = new_state, turn = next_turn, version = version + 1, updated_at = now() where id = r;
  if finish is not null then perform public._finish(r, finish); end if;
  return ver + 1;
end $$;

create or replace function public._finish(r uuid, finish jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; x jsonb; u uuid;
begin
  select * into rm from public.game_rooms where id = r;
  for x in select * from jsonb_array_elements(finish) loop
    select user_id into u from public.game_players where room_id = r and seat = (x ->> 'seat')::int and not is_bot;
    if u is not null and (x ->> 'result') in ('win', 'loss', 'draw') then
      insert into public.game_results (room_id, game, user_id, result, points)
      values (r, rm.game, u, x ->> 'result', least(greatest(coalesce((x ->> 'points')::int, 0), -1000), 1000))
      on conflict (room_id, user_id) do nothing;
    end if;
  end loop;
  update public.game_rooms set status = 'finished', result = finish, updated_at = now() where id = r;
end $$;
revoke all on function public._finish(uuid, jsonb) from public, anon, authenticated;

-- Pes et (2 kişilik oyunlarda rakip kazanır; 4 kişilikte yerine bot geçer)
create or replace function public.game_resign(r uuid) returns void
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; me int;
begin
  select * into rm from public.game_rooms where id = r for update;
  select seat into me from public.game_players where room_id = r and user_id = auth.uid();
  if me is null or rm.status <> 'playing' then raise exception 'FORBIDDEN'; end if;
  if public._seats(rm.game) = 2 then
    perform public._finish(r, jsonb_build_array(jsonb_build_object('seat', me, 'result', 'loss', 'points', 0),
      jsonb_build_object('seat', 1 - me, 'result', 'win', 'points', 3)) );
    update public.game_rooms set state = state || jsonb_build_object('resigned', me), version = version + 1 where id = r;
  else
    -- 4 kişilik: oyuncu kaybetmiş sayılır, yerine bot oynar
    insert into public.game_results (room_id, game, user_id, result, points) values (r, rm.game, auth.uid(), 'loss', 0) on conflict do nothing;
    perform public.game_leave(r);
  end if;
end $$;

-- Süre aşımı: sırası gelen oyuncu turn_seconds + 15 sn hareketsizse yerine bot geçer (botu çağıran oynatır)
create or replace function public.game_takeover(r uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; p public.game_players; secs int;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.status <> 'playing' then return false; end if;
  if not exists (select 1 from public.game_players where room_id = r and user_id = auth.uid() and not left_game) then return false; end if;
  select * into p from public.game_players where room_id = r and seat = rm.turn;
  select turn_seconds into secs from public.games where slug = rm.game;
  if p.is_bot or p.left_game then
    if rm.updated_at > now() - interval '20 seconds' then return false; end if;
  elsif rm.updated_at > now() - make_interval(secs => secs + 15) then return false;
  end if;
  update public.game_players set left_game = (not is_bot), bot_owner = auth.uid() where room_id = r and seat = rm.turn;
  update public.game_rooms set updated_at = now(), version = version + 1 where id = r;
  return true;
end $$;

-- Okey: taş çek (ortadan ya da soldakinin attığı)
create or replace function public.okey_draw(r uuid, ver int, src text) returns text
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; d text[]; tile text; left_seat int; pile jsonb;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.game <> 'okey' or rm.status <> 'playing' or rm.version <> ver then raise exception 'STALE'; end if;
  if not public.controls_seat(r, rm.turn) then raise exception 'NOT_YOUR_TURN'; end if;
  if coalesce(rm.state ->> 'phase', 'draw') <> 'draw' then raise exception 'ALREADY_DREW'; end if;
  if src = 'deck' then
    select deck into d from public.game_secret where room_id = r for update;
    if coalesce(array_length(d, 1), 0) = 0 then raise exception 'DECK_EMPTY'; end if;
    tile := d[1];
    update public.game_secret set deck = d[2:] where room_id = r;
    rm.state := rm.state || jsonb_build_object('deck_count', coalesce(array_length(d, 1), 1) - 1);
  else
    left_seat := (rm.turn + 3) % 4;
    pile := coalesce(rm.state -> 'discards' -> left_seat, '[]'::jsonb);
    if jsonb_array_length(pile) = 0 then raise exception 'EMPTY'; end if;
    tile := pile ->> (jsonb_array_length(pile) - 1);
    rm.state := jsonb_set(rm.state, array['discards', left_seat::text], pile - (jsonb_array_length(pile) - 1));
  end if;
  update public.game_hands set hand = hand || tile where room_id = r and seat = rm.turn;
  update public.game_rooms set state = rm.state || jsonb_build_object('phase', 'discard', 'drew', src), version = version + 1, updated_at = now() where id = r;
  return tile;
end $$;

-- Tavla: zar at (sunucuda)
create or replace function public.tavla_roll(r uuid, ver int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; a int := 1 + floor(random() * 6)::int; b int := 1 + floor(random() * 6)::int;
begin
  select * into rm from public.game_rooms where id = r for update;
  if rm.game <> 'tavla' or rm.status <> 'playing' or rm.version <> ver then raise exception 'STALE'; end if;
  if not public.controls_seat(r, rm.turn) then raise exception 'NOT_YOUR_TURN'; end if;
  if (rm.state ->> 'rolled')::boolean then raise exception 'ALREADY_ROLLED'; end if;
  update public.game_rooms set state = state || jsonb_build_object('dice', jsonb_build_array(a, b), 'rolled', true,
      'left', case when a = b then jsonb_build_array(a, a, a, a) else jsonb_build_array(a, b) end),
    version = version + 1, updated_at = now() where id = r;
  return jsonb_build_array(a, b);
end $$;

-- Ellerim (kontrol ettiğim koltuklar)
create or replace function public.my_hands(r uuid) returns table (seat int, hand text[])
language sql stable security definer set search_path = public as $$
  select h.seat, h.hand from public.game_hands h where h.room_id = r and public.controls_seat(r, h.seat)
$$;
-- Herkesin elindeki taş/kart sayısı (içerik değil)
create or replace function public.hand_counts(r uuid) returns table (seat int, n int)
language sql stable security definer set search_path = public as $$
  select h.seat, coalesce(array_length(h.hand, 1), 0) from public.game_hands h where h.room_id = r
$$;

grant execute on function public.game_create(text, boolean, jsonb), public.game_join(uuid), public.game_join_code(text), public.game_quick(text),
  public.game_bot(uuid, boolean), public.game_leave(uuid), public.game_start(uuid, jsonb), public.game_redeal(uuid, int, jsonb, int),
  public.game_move(uuid, int, jsonb, int, text[], jsonb, jsonb), public.game_resign(uuid), public.game_takeover(uuid),
  public.okey_draw(uuid, int, text), public.tavla_roll(uuid, int), public.my_hands(uuid), public.hand_counts(uuid) to authenticated;

-- ─── Skor tablosu ──────────────────────────────────────────────────────────
-- Puan: galibiyet 3, beraberlik 1, mağlubiyet 0 (+ oyunun verdiği ek puan)
create or replace function public.game_leaderboard(g text default null, since timestamptz default null, till timestamptz default null, lim int default 20, min_games int default 1)
returns table (user_id uuid, username text, display_name text, avatar_url text, is_verified boolean, gold boolean, games int, wins int, points int)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.is_verified, p.gold,
    count(*)::int, count(*) filter (where r.result = 'win')::int,
    (sum(case r.result when 'win' then 3 when 'draw' then 1 else 0 end) + sum(greatest(r.points, 0)) / 10)::int as pts
  from public.game_results r join public.pub_profiles p on p.id = r.user_id
  where (g is null or r.game = g) and (since is null or r.created_at >= since) and (till is null or r.created_at < till)
  group by p.id, p.username, p.display_name, p.avatar_url, p.is_verified, p.gold
  having count(*) >= coalesce(min_games, 1)
  order by pts desc, count(*) filter (where r.result = 'win') desc, count(*) asc
  limit least(greatest(lim, 1), 100)
$$;
grant execute on function public.game_leaderboard(text, timestamptz, timestamptz, int, int) to authenticated, anon;

create or replace function public.game_stats(uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(game, jsonb_build_object('games', n, 'wins', w)), '{}') from (
    select game, count(*) n, count(*) filter (where result = 'win') w from public.game_results where user_id = uid group by game) x
$$;
grant execute on function public.game_stats(uuid) to authenticated;

-- Rozetler: oyun rozetleri eklendi
create or replace function public.user_badges(uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select
      (select count(*) from public.purchases pu join auth.users u on lower(u.email) = lower(pu.email) where u.id = uid and not pu.refunded) as bought,
      (select count(*) from public.posts where user_id = uid and not hidden) as posts,
      (select count(*) from public.follows where followee = uid) as followers,
      (select count(*) from public.post_likes l join public.posts p on p.id = l.post_id where p.user_id = uid) as likes,
      (select count(*) from public.game_results where user_id = uid) as games,
      (select count(*) from public.game_results where user_id = uid and result = 'win') as wins,
      (select role from public.profiles where id = uid) as role,
      (select created_at from public.profiles where id = uid) as joined
  )
  select jsonb_build_object(
    'level', least(50, 1 + floor((s.bought * 30 + s.posts * 3 + s.followers * 2 + s.likes + s.games * 2 + s.wins * 3) / 25.0))::int,
    'list', to_jsonb(array_remove(array[
      case when s.bought >= 1 then 'buyer' end,
      case when s.bought >= 3 then 'collector' end,
      case when s.posts >= 10 then 'active' end,
      case when s.followers >= 25 then 'popular' end,
      case when s.games >= 10 then 'gamer' end,
      case when s.wins >= 50 then 'champion' end,
      case when s.role = 'rep' then 'rep' end,
      case when s.joined < now() - interval '1 year' then 'veteran' end], null)))
  from s
$$;

-- Topluluk istatistiklerine oyunlar
create or replace function public.game_admin_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then return null; end if;
  return json_build_object(
    'playing', (select count(*) from public.game_rooms where status = 'playing' and updated_at > now() - interval '10 minutes'),
    'waiting', (select count(*) from public.game_rooms where status = 'waiting'),
    'games_7d', (select count(distinct room_id) from public.game_results where created_at > now() - interval '7 days'),
    'by_game', (select coalesce(json_object_agg(game, n), '{}') from (select game, count(distinct room_id) n from public.game_results group by game) x));
end $$;
grant execute on function public.game_admin_stats() to authenticated;

-- Canlı güncelleme
do $$ begin
  begin alter publication supabase_realtime add table public.game_rooms; exception when others then null; end;
  begin alter publication supabase_realtime add table public.game_players; exception when others then null; end;
  begin alter publication supabase_realtime add table public.game_chat; exception when others then null; end;
end $$;

update public.site_settings set value = value || '{"games": true}'::jsonb where key = 'features' and not (value ? 'games');
