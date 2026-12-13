-- KastSoft · 4. adım: Gumroad satışlarını otomatik alma + rapor yükleme + hatırlatmalar
-- Supabase SQL Editor'de bir kez çalıştırılır (tekrar çalıştırmak güvenlidir).
--
-- Akış:
--  1) Gumroad her satışta "Ping" gönderir → Edge Function (supabase/functions/gumroad-ping)
--     → gumroad_ingest(). Satış, temsilci koduna (ks_ref) veya ortak e-postasına göre eşleşir.
--  2) Ping kurulmadıysa ya da kaçırdıysa: Gumroad'dan indirilen satış raporu (CSV/Excel)
--     panelden yüklenir → gumroad_import(). Aynı satış iki kez sayılmaz (sale_id).
--  3) Her satış kaydı temsilcinin aylık toplamına (rep_sales) eklenir; seviye ve komisyon
--     mevcut tetikleyiciyle güncellenir. Komisyon oranı değişince "Gumroad'da güncelle" hatırlatması çıkar.

-- ─── Profil: Gumroad ortak e-postası ve oran eşitleme durumu ────────────────
alter table public.profiles add column if not exists gumroad_email text;
alter table public.profiles add column if not exists rate_synced boolean not null default true;

create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if old.birth_date is not null and new.birth_date is distinct from old.birth_date then raise exception 'FORBIDDEN'; end if;
  if (new.username, new.role, new.ref_code, new.gumroad_affiliate_id, new.rep_level, new.commission_rate,
      new.referred_by, new.is_blocked, new.is_verified, new.gold_until, new.gumroad_email, new.rate_synced)
     is distinct from
     (old.username, old.role, old.ref_code, old.gumroad_affiliate_id, old.rep_level, old.commission_rate,
      old.referred_by, old.is_blocked, old.is_verified, old.gold_until, old.gumroad_email, old.rate_synced) then
    raise exception 'FORBIDDEN';
  end if;
  return new;
end $$;

-- Komisyon oranı değişince (otomatik seviye ya da elle) Gumroad'da da güncellenmesi gerekir
create or replace function public.mark_rate_unsynced() returns trigger
language plpgsql as $$
begin
  if new.commission_rate is distinct from old.commission_rate and new.rate_synced is not distinct from old.rate_synced
     and new.role in ('rep', 'admin') then
    new.rate_synced := false;
  end if;
  return new;
end $$;
drop trigger if exists profiles_rate_sync on public.profiles;
create trigger profiles_rate_sync before update on public.profiles for each row execute function public.mark_rate_unsynced();

drop function if exists public.admin_users();
create function public.admin_users() returns table (
  id uuid, email text, username text, display_name text, role text, ref_code text,
  gumroad_affiliate_id text, rep_level text, commission_rate numeric, is_blocked boolean,
  is_verified boolean, gold_until timestamptz, birth_date date, created_at timestamptz, last_sign_in_at timestamptz,
  gumroad_email text, rate_synced boolean
) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select p.id, u.email::text, p.username, p.display_name, p.role, p.ref_code, p.gumroad_affiliate_id,
    p.rep_level, p.commission_rate, p.is_blocked, p.is_verified, p.gold_until, p.birth_date, p.created_at, u.last_sign_in_at,
    p.gumroad_email, p.rate_synced
  from public.profiles p join auth.users u on u.id = p.id order by p.created_at desc;
end $$;
grant execute on function public.admin_users() to authenticated;

-- ─── Gumroad bağlantı ayarı (gizli anahtar sadece yöneticide) ────────────────
create table if not exists public.gumroad_config (
  id int primary key default 1 check (id = 1),
  ping_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_ping_at timestamptz,
  last_ping_note text,
  last_import_at timestamptz
);
insert into public.gumroad_config (id) values (1) on conflict do nothing;
alter table public.gumroad_config enable row level security;
drop policy if exists "gumroad: yönetici" on public.gumroad_config;
create policy "gumroad: yönetici" on public.gumroad_config for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.gumroad_new_key() returns text
language plpgsql security definer set search_path = public as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.gumroad_config set ping_key = k where id = 1;
  return k;
end $$;
grant execute on function public.gumroad_new_key() to authenticated;

-- ─── Tek tek satış kayıtları ─────────────────────────────────────────────────
create table if not exists public.rep_sale_events (
  id uuid primary key default gen_random_uuid(),
  sale_id text not null,
  kind text not null default 'sale' check (kind in ('sale', 'refund')),
  source text not null default 'ping' check (source in ('ping', 'csv')),
  rep_id uuid references public.profiles (id) on delete set null,
  matched_by text,                     -- 'ref' | 'email' | 'admin'
  affiliate text,                      -- Gumroad'un bildirdiği ortak e-postası
  ref text,                            -- linkteki ks_ref
  month date not null,
  sold_at timestamptz,
  product text,
  is_sub boolean not null default false,
  is_renewal boolean not null default false,
  revenue numeric(12,2) not null default 0,
  commission numeric(12,2) not null default 0,
  currency text not null default 'USD',
  country text,
  created_at timestamptz not null default now(),
  unique (sale_id, kind)
);
create index if not exists rep_sale_events_rep on public.rep_sale_events (rep_id, month);
alter table public.rep_sale_events enable row level security;
drop policy if exists "satış kaydı: yönetici" on public.rep_sale_events;
create policy "satış kaydı: yönetici" on public.rep_sale_events for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "satış kaydı: temsilci kendini görür" on public.rep_sale_events;
create policy "satış kaydı: temsilci kendini görür" on public.rep_sale_events for select using (rep_id = auth.uid());

-- Kaydı temsilcinin aylık toplamına ekle (sgn = 1) ya da çıkar (sgn = -1)
create or replace function public.apply_sale_event(e public.rep_sale_events, sgn int) returns void
language plpgsql security definer set search_path = public as $$
declare s int;
begin
  if e.rep_id is null then return; end if;
  s := sgn * (case when e.kind = 'refund' then -1 else 1 end);
  insert into public.rep_sales as r (rep_id, month, sales, gold_subs, revenue, commission, currency)
  values (e.rep_id, e.month,
    greatest(0, s * (case when e.is_sub then 0 else 1 end)),
    greatest(0, s * (case when e.is_sub and not e.is_renewal then 1 else 0 end)),
    greatest(0, s * e.revenue), greatest(0, s * e.commission), e.currency)
  on conflict (rep_id, month) do update set
    sales = greatest(0, r.sales + s * (case when e.is_sub then 0 else 1 end)),
    gold_subs = greatest(0, r.gold_subs + s * (case when e.is_sub and not e.is_renewal then 1 else 0 end)),
    revenue = greatest(0, r.revenue + s * e.revenue),
    commission = greatest(0, r.commission + s * e.commission);
end $$;

create or replace function public.rep_sale_events_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.apply_sale_event(old, -1); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.apply_sale_event(new, 1); end if;
  return null;
end $$;
drop trigger if exists rep_sale_events_apply on public.rep_sale_events;
create trigger rep_sale_events_apply after insert or update or delete on public.rep_sale_events
  for each row execute function public.rep_sale_events_changed();

-- Temsilciyi bul: önce linkteki kod, sonra Gumroad ortak e-postası
create or replace function public.match_rep(refc text, aff text, out rid uuid, out how text)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(refc, '') <> '' then
    select id into rid from public.profiles where lower(ref_code) = lower(refc) and role in ('rep', 'admin') limit 1;
    if rid is not null then how := 'ref'; return; end if;
  end if;
  if coalesce(aff, '') <> '' then
    select p.id into rid from public.profiles p join auth.users u on u.id = p.id
      where p.role in ('rep', 'admin') and (lower(p.gumroad_email) = lower(aff) or lower(u.email) = lower(aff)) limit 1;
    if rid is not null then how := 'email'; return; end if;
  end if;
end $$;

-- ─── Gumroad Ping (Edge Function çağırır) ────────────────────────────────────
create or replace function public.gumroad_ingest(k text, p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  cfg public.gumroad_config;
  ev_kind text;
  refc text;
  aff text;
  m record;
  ts timestamptz;
  n int;
begin
  select * into cfg from public.gumroad_config where id = 1;
  if k is null or k <> cfg.ping_key then return 'bad key'; end if;
  ev_kind := case coalesce(p->>'resource_name', 'sale') when 'sale' then 'sale' when 'refund' then 'refund' else null end;
  if ev_kind is null then
    update public.gumroad_config set last_ping_at = now(), last_ping_note = 'ignored: ' || (p->>'resource_name') where id = 1;
    return 'ignored';
  end if;
  if coalesce(p->>'test', 'false') = 'true' then
    update public.gumroad_config set last_ping_at = now(), last_ping_note = 'test: ' || coalesce(p->>'product_name', '') where id = 1;
    return 'test ok';
  end if;
  refc := coalesce(nullif(p->>'url_params[ks_ref]', ''), nullif(p #>> '{url_params,ks_ref}', ''), nullif(p->>'url_params[ref]', ''));
  aff := nullif(lower(p->>'affiliate'), '');
  select * into m from public.match_rep(refc, aff);
  begin ts := (p->>'sale_timestamp')::timestamptz; exception when others then ts := now(); end;
  insert into public.rep_sale_events (sale_id, kind, source, rep_id, matched_by, affiliate, ref, month, sold_at, product,
    is_sub, is_renewal, revenue, commission, currency, country)
  values (p->>'sale_id', ev_kind, 'ping', m.rid, m.how, aff, refc, date_trunc('month', coalesce(ts, now()))::date, ts, p->>'product_name',
    coalesce(p->>'subscription_id', '') <> '' or coalesce(p->>'recurrence', '') <> '',
    coalesce(p->>'is_recurring_charge', 'false') = 'true',
    coalesce(nullif(p->>'price', '')::numeric, 0) / 100,
    coalesce(nullif(p->>'affiliate_credit_amount_cents', '')::numeric, 0) / 100,
    'USD', p->>'ip_country')
  on conflict (sale_id, kind) do nothing;
  get diagnostics n = row_count;
  update public.gumroad_config set last_ping_at = now(),
    last_ping_note = ev_kind || ': ' || coalesce(p->>'product_name', '') || case when m.rid is null then '' else ' → ' || m.how end where id = 1;
  return case when n = 0 then 'duplicate' else 'ok' end;
end $$;
-- Gizli anahtar (k) olmadan hiçbir şey yazmaz; bu yüzden Edge Function herkese açık anahtarla çağırabilir.
grant execute on function public.gumroad_ingest(text, jsonb) to anon, service_role;

-- ─── Rapor yükleme (panelden, CSV/Excel) ─────────────────────────────────────
-- rows: [{sale_id, date, product, price, commission, affiliate, ref, is_sub, renewal, refunded, country}]
create or replace function public.gumroad_import(rows jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  m record;
  ts timestamptz;
  ins int := 0; dup int := 0; matched int := 0; unmatched_aff int := 0; n int;
  kinds text[];
  kd text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    continue when coalesce(r->>'sale_id', '') = '';
    select * into m from public.match_rep(r->>'ref', lower(nullif(r->>'affiliate', '')));
    begin ts := (r->>'date')::timestamptz; exception when others then ts := null; end;
    kinds := case when coalesce((r->>'refunded')::boolean, false) then array['sale', 'refund'] else array['sale'] end;
    foreach kd in array kinds loop
      insert into public.rep_sale_events (sale_id, kind, source, rep_id, matched_by, affiliate, ref, month, sold_at, product,
        is_sub, is_renewal, revenue, commission, currency, country)
      values (r->>'sale_id', kd, 'csv', m.rid, m.how, lower(nullif(r->>'affiliate', '')), nullif(r->>'ref', ''),
        date_trunc('month', coalesce(ts, now()))::date, ts, r->>'product',
        coalesce((r->>'is_sub')::boolean, false), coalesce((r->>'renewal')::boolean, false),
        coalesce((r->>'price')::numeric, 0), coalesce((r->>'commission')::numeric, 0), 'USD', r->>'country')
      on conflict (sale_id, kind) do nothing;
      get diagnostics n = row_count;
      if kd = 'sale' then
        if n = 0 then dup := dup + 1; else ins := ins + 1;
          if m.rid is not null then matched := matched + 1;
          elsif coalesce(r->>'affiliate', '') <> '' then unmatched_aff := unmatched_aff + 1; end if;
        end if;
      end if;
    end loop;
  end loop;
  update public.gumroad_config set last_import_at = now() where id = 1;
  return json_build_object('inserted', ins, 'duplicates', dup, 'matched', matched, 'unmatched_affiliate', unmatched_aff);
end $$;
grant execute on function public.gumroad_import(jsonb) to authenticated;

-- ─── Hatırlatmalar (panel özeti ve sitedeki yönetici rozeti) ─────────────────
create or replace function public.admin_reminders() returns json
language plpgsql stable security definer set search_path = public as $$
declare cfg public.gumroad_config; ping_live boolean;
begin
  if not public.is_admin() then return null; end if;
  select * into cfg from public.gumroad_config where id = 1;
  ping_live := cfg.last_ping_at is not null and cfg.last_ping_at > now() - interval '45 days';
  return json_build_object(
    'apps', (select count(*) from public.rep_applications where status = 'pending'),
    'rate_sync', (select count(*) from public.profiles where role = 'rep' and not rate_synced),
    'unmatched', (select count(*) from public.rep_sale_events where rep_id is null and affiliate is not null and kind = 'sale'),
    'ping_setup', cfg.last_ping_at is null,
    'report_due', not ping_live and (cfg.last_import_at is null or cfg.last_import_at < date_trunc('month', now())),
    'last_ping_at', cfg.last_ping_at,
    'last_import_at', cfg.last_import_at
  );
end $$;
grant execute on function public.admin_reminders() to authenticated;

-- Denetim kaydı
drop trigger if exists audit_rep_sale_events on public.rep_sale_events;
create trigger audit_rep_sale_events after insert or update or delete on public.rep_sale_events
  for each row execute function public.log_change();
