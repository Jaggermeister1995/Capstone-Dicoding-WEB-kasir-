create or replace function public.auth_signup_status(requested_role text)
returns table (allowed boolean, bootstrap_owner boolean, message text)
language sql
stable
security definer
set search_path = ''
as $$
  select false, false, 'Pendaftaran mandiri ditutup. Minta undangan dari Admin.'::text;
$$;

revoke all on function public.auth_signup_status(text) from public;
grant execute on function public.auth_signup_status(text) to anon, authenticated;

create or replace function public.handle_new_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
  requested_role_value text := coalesce(new.raw_user_meta_data ->> 'requested_role', 'karyawan');
  owner_exists boolean;
  bootstrap_owner boolean := false;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;

  if requested_role_value not in ('pemilik', 'admin', 'karyawan') then
    requested_role_value := 'karyawan';
  end if;

  perform pg_advisory_xact_lock(825614203);
  select exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'pemilik' and p.approved and u.email_confirmed_at is not null
  ) into owner_exists;

  if not owner_exists then
    if requested_role_value <> 'pemilik' or new.raw_user_meta_data ->> 'bootstrap_owner' is distinct from 'true' then
      raise exception 'Akun Pemilik pertama harus disiapkan melalui Supabase Auth sebelum undangan Admin dan Karyawan dikirim.';
    end if;
    bootstrap_owner := true;
  end if;

  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));
  insert into public.profiles as current_profile (
    id, email, name, role, requested_role, approved, frozen,
    approved_by_admin, approved_by_owner
  ) values (
    new.id, lower(new.email), profile_name,
    case when bootstrap_owner then 'pemilik' else 'karyawan' end,
    requested_role_value, bootstrap_owner, false, bootstrap_owner, bootstrap_owner
  )
  on conflict (id) do update
    set email = excluded.email,
        name = excluded.name,
        role = case when current_profile.frozen then current_profile.role else excluded.role end,
        requested_role = case when current_profile.frozen then current_profile.requested_role else excluded.requested_role end,
        approved = case when current_profile.frozen then false else excluded.approved end,
        approved_by_admin = case when current_profile.frozen then current_profile.approved_by_admin else excluded.approved_by_admin end,
        approved_by_owner = case when current_profile.frozen then current_profile.approved_by_owner else excluded.approved_by_owner end,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_auth_profile();

drop trigger if exists on_auth_user_confirmed_profile on auth.users;
create trigger on_auth_user_confirmed_profile
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_new_auth_profile();
