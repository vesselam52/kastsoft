-- Temsilci başvurusunda Gumroad hesabının e-postası; onaylanınca profile aktarılır (satış eşleştirmesi için).
alter table public.rep_applications add column if not exists gumroad_email text check (length(gumroad_email) <= 200);

create or replace function public.rep_app_gumroad() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and coalesce(new.gumroad_email, '') <> '' then
    update public.profiles set gumroad_email = lower(trim(new.gumroad_email))
    where id = new.user_id and coalesce(gumroad_email, '') = '';
  end if;
  return new;
end $$;

drop trigger if exists rep_app_gumroad on public.rep_applications;
create trigger rep_app_gumroad after update of status on public.rep_applications
  for each row execute function public.rep_app_gumroad();
