-- 014: Temsilci yapılan her üyenin ref kodu olur (vitrin /t/ad ve ref linkleri çalışsın)
create or replace function public.rep_ref_default() returns trigger
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if new.role = 'rep' and new.ref_code is null then
    c := left(regexp_replace(lower(new.username), '[^a-z0-9_-]', '', 'g'), 40);
    while length(c) < 2 or exists (select 1 from public.profiles where ref_code = c and id <> new.id) loop
      c := left(c, 34) || floor(random() * 9000 + 1000)::int;
    end loop;
    new.ref_code := c;
  end if;
  return new;
end $$;
drop trigger if exists profiles_rep_ref on public.profiles;
create trigger profiles_rep_ref before insert or update of role, ref_code on public.profiles for each row execute function public.rep_ref_default();

-- Ref kodu olmayan mevcut temsilciler
update public.profiles set ref_code = null where role = 'rep' and ref_code is null;
