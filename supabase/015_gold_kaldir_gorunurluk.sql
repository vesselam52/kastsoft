-- 015: Gold üyelik kaldırıldı; ürünlere görünürlük (herkes / temsilciler / sadece yönetici)
-- Gold sütunları silinmez (geri dönüş kolay olsun), sadece kullanılmaz.

create or replace function public.is_rep() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('rep', 'admin') and not is_blocked)
$$;
grant execute on function public.is_rep() to anon, authenticated;

alter table public.products add column if not exists visibility text not null default 'public'
  check (visibility in ('public', 'reps', 'admin'));

drop policy if exists "ürün: yayındakileri herkes görür" on public.products;
create policy "ürün: yayındakileri herkes görür" on public.products for select
  using ((published and (visibility = 'public' or (visibility = 'reps' and public.is_rep()))) or public.is_admin());

-- Gold kapalı: özellik bayrağı, dahil ürünler, davet ödülü (Gold günü veriyordu)
update public.site_settings set value = value || '{"gold": false}'::jsonb where key = 'features';
update public.site_settings set value = value || '{"enabled": false}'::jsonb where key = 'invite';
update public.products set gold_included = false where gold_included;

-- Etkinlikler artık Gold'a özel değil: giriş yapan her üye katılım linkini görür
create or replace function public.event_list() returns table (id uuid, kind text, title jsonb, description jsonb, cover_url text,
  starts_at timestamptz, ends_at timestamptz, gold_only boolean, product_slug text, link text, can_join boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.title, e.description, e.cover_url, e.starts_at, e.ends_at, false, e.product_slug,
    case when auth.uid() is not null then e.link end, auth.uid() is not null
  from public.events e
  where e.active and coalesce(e.ends_at, e.starts_at + interval '1 day') > now() - interval '1 day'
  order by e.starts_at
$$;
grant execute on function public.event_list() to anon, authenticated;
update public.events set gold_only = false where gold_only;
