-- 013: Kullanıcı adı seçme / değiştirme (haftada 1) ve Google adının gizlenmesi
-- Sitede kimse Google/Gmail adıyla ya da e-postasının başıyla görünmez; herkes kendi seçtiği kullanıcı adıyla görünür.

alter table public.profiles add column if not exists username_chosen boolean not null default false;
alter table public.profiles add column if not exists username_changed_at timestamptz;

-- Eski kullanıcı adları: eski linkler (/t/?u=eski, /u/?n=eski) yeni ada yönlenir
create table if not exists public.username_history (
  old text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  changed_at timestamptz not null default now()
);
alter table public.username_history enable row level security;
drop policy if exists "eski ad: yönetici" on public.username_history;
create policy "eski ad: yönetici" on public.username_history for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Rastgele, kimliği belli etmeyen kullanıcı adı: oyuncu12345
create or replace function public._rand_username() returns text
language plpgsql security definer set search_path = public as $$
declare u text;
begin
  loop
    u := 'oyuncu' || floor(random() * 90000 + 10000)::int;
    exit when not exists (select 1 from public.profiles where lower(username) = u)
      and not exists (select 1 from public.username_history where lower(old) = u);
  end loop;
  return u;
end $$;
revoke all on function public._rand_username() from public, anon, authenticated;

-- Yeni üye: e-postadan ya da Google adından türetilmiş ad YOK
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  bd date := nullif(m ->> 'birth_date', '')::date;
  uname text := lower(regexp_replace(coalesce(m ->> 'username', ''), '[^a-zA-Z0-9_.]', '', 'g'));
  chosen boolean := true;
begin
  if bd is not null and not public.is_adult(bd) then
    raise exception 'UNDER_18';
  end if;
  -- e-posta formunda seçilen ad geçerliyse kullan; yoksa rastgele ad ver ve sonra seçtir
  if uname !~ '^[a-z][a-z0-9_.]{2,19}$' or exists (select 1 from public.profiles where lower(username) = uname)
     or exists (select 1 from public.username_history where lower(old) = uname) then
    uname := public._rand_username(); chosen := false;
  end if;
  insert into public.profiles (id, username, display_name, birth_date, role, username_chosen)
  values (new.id, uname, null, bd,
    case when exists (select 1 from public.admin_emails a where lower(a.email) = lower(new.email)) then 'admin' else 'user' end, chosen);
  return new;
end $$;

-- Var olan üyeler: Google'dan gelen görünen adı sil; e-postanın başı olan kullanıcı adlarını rastgele adla değiştir
do $$
declare r record; nu text;
begin
  update public.profiles p set display_name = null
  from auth.users u
  where u.id = p.id and p.display_name is not null
    and (p.display_name = u.raw_user_meta_data ->> 'full_name' or p.display_name = u.raw_user_meta_data ->> 'name'
         or lower(p.display_name) = lower(split_part(u.email, '@', 1)));
  for r in select p.id, p.username from public.profiles p join auth.users u on u.id = p.id
           where lower(p.username) like lower(left(regexp_replace(split_part(u.email, '@', 1), '[^a-zA-Z0-9_]', '', 'g'), 18)) || '%'
             and not p.username_chosen loop
    nu := public._rand_username();
    insert into public.username_history (old, user_id) values (r.username, r.id) on conflict (old) do nothing;
    update public.profiles set username = nu where id = r.id;
  end loop;
end $$;

-- Kullanıcı adı kuralları: 3-20 karakter, harfle başlar, küçük harf/rakam/_/.
create or replace function public.username_check(u text) returns text
language plpgsql stable security definer set search_path = public as $$
declare x text := lower(trim(u)); bad text;
begin
  if x !~ '^[a-z][a-z0-9_.]{2,19}$' then return 'FORMAT'; end if;
  if x ~ '(\.\.|__|\.$)' then return 'FORMAT'; end if;
  -- ayrılmış adlar
  if x in ('admin', 'administrator', 'yonetici', 'yonetim', 'kastsoft', 'kast', 'destek', 'support', 'moderator', 'mod', 'root', 'system',
           'sistem', 'official', 'resmi', 'temsilci', 'gumroad', 'google', 'null', 'undefined', 'oyuncu') then return 'RESERVED'; end if;
  if x ~ '^(kastsoft|admin|yonetici|moderator|destek)' then return 'RESERVED'; end if;
  -- uygunsuz kelimeler
  foreach bad in array array['amk', 'aq', 'orospu', 'sik', 'yarrak', 'got', 'pic', 'pezevenk', 'kahpe', 'ibne', 'gavat', 'fuck', 'shit', 'bitch', 'porn', 'sex', 'nazi', 'hitler'] loop
    if x ~ ('(^|[_.0-9])' || bad || '($|[_.0-9])') or (length(bad) >= 5 and position(bad in x) > 0) then return 'BAD'; end if;
  end loop;
  if exists (select 1 from public.profiles where lower(username) = x and id <> auth.uid()) then return 'TAKEN'; end if;
  if exists (select 1 from public.username_history where lower(old) = x and user_id <> auth.uid()) then return 'TAKEN'; end if;
  return 'OK';
end $$;


-- guard_profile: kullanıcı adı yalnızca set_username ile değişir
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if old.birth_date is not null and new.birth_date is distinct from old.birth_date then raise exception 'FORBIDDEN'; end if;
  if coalesce(current_setting('ks.uname', true), '') <> '1'
     and (new.username, new.username_chosen, new.username_changed_at) is distinct from (old.username, old.username_chosen, old.username_changed_at) then
    raise exception 'FORBIDDEN';
  end if;
  if (new.role, new.ref_code, new.gumroad_affiliate_id, new.rep_level, new.commission_rate,
      new.referred_by, new.is_blocked, new.is_verified, new.gold_until, new.gumroad_email, new.rate_synced, new.invited_by, new.invite_rewarded)
     is distinct from
     (old.role, old.ref_code, old.gumroad_affiliate_id, old.rep_level, old.commission_rate,
      old.referred_by, old.is_blocked, old.is_verified, old.gold_until, old.gumroad_email, old.rate_synced, old.invited_by, old.invite_rewarded) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;

-- Kullanıcı adını belirle / değiştir. İlk seçim serbest, sonra haftada bir.
create or replace function public.set_username(u text) returns text
language plpgsql security definer set search_path = public as $$
declare me public.profiles; x text := lower(trim(u)); chk text;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'FORBIDDEN'; end if;
  perform set_config('ks.uname', '1', true);
  if x = lower(me.username) then
    update public.profiles set username_chosen = true where id = me.id;
    return x;
  end if;
  if me.username_chosen and me.username_changed_at is not null and me.username_changed_at > now() - interval '7 days' then
    raise exception 'USERNAME_WAIT:%', to_char(me.username_changed_at + interval '7 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end if;
  chk := public.username_check(x);
  if chk <> 'OK' then raise exception 'USERNAME_%', chk; end if;
  insert into public.username_history (old, user_id) values (me.username, me.id)
    on conflict (old) do update set user_id = excluded.user_id, changed_at = now();
  delete from public.username_history where lower(old) = x and user_id = me.id;   -- kendi eski adına dönüş
  update public.profiles set username = x, username_chosen = true,
    username_changed_at = case when me.username_chosen then now() else me.username_changed_at end
  where id = me.id;
  return x;
end $$;

-- Eski addan yeni ada (linkler bozulmasın)
create or replace function public.resolve_username(u text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select username from public.profiles where lower(username) = lower(trim(u)) limit 1),
    (select p.username from public.username_history h join public.profiles p on p.id = h.user_id where lower(h.old) = lower(trim(u)) limit 1));
$$;

grant execute on function public.username_check(text), public.set_username(text) to authenticated;
grant execute on function public.resolve_username(text) to anon, authenticated;

-- Davet linkleri eski kullanıcı adıyla da çalışsın
create or replace function public.claim_invite(code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me public.profiles; inv uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.invited_by is not null or me.created_at < now() - interval '7 days' then return false; end if;
  select id into inv from public.profiles where lower(username) = lower(coalesce(public.resolve_username(code), '')) and id <> me.id and not is_blocked;
  if inv is null then return false; end if;
  update public.profiles set invited_by = inv where id = me.id;
  insert into public.notifications (user_id, kind, actor, body) values (inv, 'invite_join', me.id, null);
  return true;
end $$;
grant execute on function public.claim_invite(text) to authenticated;
