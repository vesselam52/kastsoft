-- KastSoft: jeton hareketleri. Gumroad'dan jeton paketi satılınca jeton otomatik yüklenir.
-- Jeton sistemi kapalıyken de kayıt tutulur; nakde çevirme yok (proje kuralı).

create table if not exists public.token_ledger (
  id uuid primary key default gen_random_uuid(),
  email text not null,                     -- Gumroad alıcı e-postası (küçük harf)
  delta int not null,                      -- + yükleme, - harcama / iade
  reason text not null,                    -- purchase, refund, gift, spend, admin
  sale_id text,
  package_id uuid references public.token_packages(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (sale_id, reason)
);
create index if not exists token_ledger_email on public.token_ledger (lower(email));
alter table public.token_ledger enable row level security;
drop policy if exists "jeton: kendi" on public.token_ledger;
create policy "jeton: kendi" on public.token_ledger for select using (lower(email) = lower(auth.jwt() ->> 'email'));
drop policy if exists "jeton: admin" on public.token_ledger;
create policy "jeton: admin" on public.token_ledger for all using (public.is_admin()) with check (public.is_admin());

-- Satın alım hangi jeton paketine ait? (Gumroad linkindeki /l/<permalink>)
create or replace function public.token_package_by_permalink(pl text) returns public.token_packages
language sql stable security definer set search_path = public as $$
  select * from public.token_packages
  where coalesce(pl, '') <> '' and gumroad_url ~* ('/l/' || regexp_replace(pl, '[^A-Za-z0-9_-]', '', 'g') || '([/?#]|$)')
  limit 1
$$;

create or replace function public.purchase_tokens() returns trigger
language plpgsql security definer set search_path = public as $$
declare pk public.token_packages;
begin
  pk := public.token_package_by_permalink(new.product_permalink);
  if pk.id is null or coalesce(new.email, '') = '' then return new; end if;
  if tg_op = 'INSERT' and not new.refunded then
    insert into public.token_ledger (email, delta, reason, sale_id, package_id)
    values (lower(new.email), pk.tokens + pk.bonus, 'purchase', new.sale_id, pk.id)
    on conflict (sale_id, reason) do nothing;
  elsif tg_op = 'UPDATE' and new.refunded and not old.refunded then
    insert into public.token_ledger (email, delta, reason, sale_id, package_id)
    select lower(new.email), -l.delta, 'refund', new.sale_id, pk.id
    from public.token_ledger l where l.sale_id = new.sale_id and l.reason = 'purchase'
    on conflict (sale_id, reason) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists purchases_tokens on public.purchases;
create trigger purchases_tokens after insert or update of refunded on public.purchases
  for each row execute function public.purchase_tokens();

-- Kendi jeton bakiyem
create or replace function public.my_tokens() returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from public.token_ledger where lower(email) = lower(auth.jwt() ->> 'email')
$$;
grant execute on function public.my_tokens() to authenticated;
