-- 017: Temsilci portföyü (2026-12-14)
-- Temsilcinin linkiyle gelip üye olan kişi kalıcı olarak o temsilcinin portföyüne girer (profiles.referred_by).
-- O kişinin bütün alışverişleri süre sınırı olmadan temsilciye yazılır; ayırmayı/değiştirmeyi sadece yönetici yapar.

-- guard_profile: referred_by sadece boşken ve sadece claim_rep üzerinden (ks.rep bayrağı) dolabilir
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
      case when coalesce(current_setting('ks.rep', true), '') = '1' and old.referred_by is null then new.referred_by else old.referred_by end, old.is_blocked, old.is_verified, old.gold_until, old.gumroad_email, old.rate_synced, old.invited_by, old.invite_rewarded) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;

-- Üye girişinde: kişi henüz kimsenin portföyünde değilse linkle geldiği temsilciye bağlanır
create or replace function public.claim_rep(code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me public.profiles; rid uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.referred_by is not null or me.role <> 'user' or me.is_guest then return false; end if;
  select id into rid from public.profiles where lower(ref_code) = lower(trim(code)) and role = 'rep' limit 1;
  if rid is null or rid = me.id then return false; end if;
  perform set_config('ks.rep', '1', true);
  update public.profiles set referred_by = rid where id = me.id and referred_by is null;
  perform set_config('ks.rep', '', true);
  insert into public.notifications (user_id, kind, actor, body) values (rid, 'portfolio_join', me.id, null);
  return true;
end $$;
grant execute on function public.claim_rep(text) to authenticated;

-- Giriş yapmış kişinin portföy temsilcisi (Gumroad linklerine her zaman bu eklenir)
create or replace function public.my_rep() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('code', r.ref_code, 'affiliate', r.gumroad_affiliate_id)
  from public.profiles me join public.profiles r on r.id = me.referred_by
  where me.id = auth.uid() and r.role = 'rep' and r.ref_code is not null
$$;
grant execute on function public.my_rep() to authenticated;

-- Satış geldiğinde: alıcının e-postası bir portföy üyesine aitse satış o temsilciye yazılır (linkten önce gelir)
create or replace function public.portfolio_rep(mail text, out rid uuid, out how text)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(mail, '') = '' then return; end if;
  select pr.referred_by into rid from public.profiles pr join auth.users u on u.id = pr.id
    join public.profiles r on r.id = pr.referred_by and r.role = 'rep'
    where lower(u.email) = lower(mail) limit 1;
  if rid is not null then how := 'portfolio'; end if;
end $$;
revoke all on function public.portfolio_rep(text) from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.gumroad_ingest(text,jsonb)'::regprocedure);
  if position('portfolio_rep' in d) = 0 then
    d := replace(d, 'select * into m from public.match_rep(refc, aff);',
      'select * into m from public.portfolio_rep(p->>''email'');
  if m.rid is null then select * into m from public.match_rep(refc, aff); end if;');
    execute d;
  end if;
end $$;

-- Yönetici kullanıcı listesi: portföy temsilcisi de görünsün
drop function if exists public.admin_users();
create function public.admin_users() returns table (
  id uuid, email text, username text, display_name text, role text, ref_code text,
  gumroad_affiliate_id text, rep_level text, commission_rate numeric, is_blocked boolean,
  is_verified boolean, gold_until timestamptz, birth_date date, created_at timestamptz, last_sign_in_at timestamptz,
  gumroad_email text, rate_synced boolean, referred_by uuid, rep_username text, portfolio int
) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select p.id, u.email::text, p.username, p.display_name, p.role, p.ref_code, p.gumroad_affiliate_id,
    p.rep_level, p.commission_rate, p.is_blocked, p.is_verified, p.gold_until, p.birth_date, p.created_at, u.last_sign_in_at,
    p.gumroad_email, p.rate_synced, p.referred_by, r.username,
    (select count(*)::int from public.members x where x.referred_by = p.id)
  from public.members p join auth.users u on u.id = p.id left join public.profiles r on r.id = p.referred_by
  order by p.created_at desc;
end $$;
grant execute on function public.admin_users() to authenticated;

-- Temsilci paneline portföy listesi (kullanıcı adı, katılma tarihi, alışveriş sayısı; e-posta gösterilmez)
do $$
declare d text;
begin
  d := pg_get_functiondef('public._rep_dash(uuid)'::regprocedure);
  if position('''portfolio''' in d) = 0 then
    d := replace(d, '''news'', (select', '''portfolio'', (select coalesce(json_agg(x order by x.joined desc), ''[]'') from (
        select pf.username, pf.created_at as joined,
          (select count(*) from public.purchases pu join auth.users au on lower(au.email) = lower(pu.email) where au.id = pf.id and not pu.refunded) as buys,
          (select coalesce(sum(pu.price), 0) from public.purchases pu join auth.users au on lower(au.email) = lower(pu.email) where au.id = pf.id and not pu.refunded) as spent
        from public.profiles pf where pf.referred_by = me.id and not pf.is_guest) x),
    ''news'', (select');
    execute d;
  end if;
end $$;
