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
  first_auth_user boolean;
  bootstrap_owner boolean := false;
  bootstrap_admin boolean := false;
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
    if requested_role_value = 'pemilik' and new.raw_user_meta_data ->> 'bootstrap_owner' = 'true' then
      bootstrap_owner := true;
    else
      select not exists (select 1 from public.profiles)
        and not exists (select 1 from auth.users u where u.id <> new.id)
        into first_auth_user;
      if first_auth_user then
        bootstrap_admin := true;
        requested_role_value := 'admin';
      else
        raise exception 'Undang Pemilik pertama dari dashboard Admin sebelum membuat akun lain.';
      end if;
    end if;
  end if;

  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));
  insert into public.profiles as current_profile (
    id, email, name, role, requested_role, approved, frozen,
    approved_by_admin, approved_by_owner
  ) values (
    new.id,
    lower(new.email),
    profile_name,
    case when bootstrap_owner then 'pemilik' when bootstrap_admin then 'admin' else 'karyawan' end,
    requested_role_value,
    bootstrap_owner or bootstrap_admin,
    false,
    bootstrap_owner or bootstrap_admin,
    bootstrap_owner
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

do $$
declare
  auth_count integer;
  profile_count integer;
  updated_count integer;
begin
  select count(*) into auth_count from auth.users;
  select count(*) into profile_count from public.profiles;
  if auth_count <> 1 or profile_count <> 1 then
    raise exception 'Bootstrap Admin dibatalkan: database harus memiliki tepat satu user dan satu profil sebelum migrasi ini.';
  end if;

  update public.profiles p
  set role = 'admin',
      requested_role = 'admin',
      approved = true,
      frozen = false,
      approved_by_admin = true,
      approved_by_owner = false,
      updated_at = now()
  where p.id = (select u.id from auth.users u where u.email_confirmed_at is not null)
    and p.role = 'karyawan'
    and p.requested_role = 'karyawan'
    and not p.approved
    and not p.frozen;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Bootstrap Admin dibatalkan: profil tunggal tidak cocok dengan akun awal Karyawan yang belum disetujui.';
  end if;
end;
$$;
