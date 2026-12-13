-- KastSoft · 5. adım: Gumroad Ping'ini mevcut başka bir adrese de iletme
-- Gumroad tek bir Ping adresi kabul eder. Gumroad'da zaten bir adres varsa (ör. KAST lisans sistemi),
-- o adres panelden buraya kaydedilir; KastSoft'un alıcısı her ping'i aynen oraya da iletir.
alter table public.gumroad_config add column if not exists forward_url text
  check (forward_url is null or forward_url ~ '^https://');

-- Alıcı fonksiyon, doğru gizli anahtarla sorarsa iletme adresini öğrenir
create or replace function public.gumroad_forward(k text) returns text
language sql stable security definer set search_path = public as $$
  select forward_url from public.gumroad_config where id = 1 and k is not null and ping_key = k
$$;
grant execute on function public.gumroad_forward(text) to anon, service_role;
