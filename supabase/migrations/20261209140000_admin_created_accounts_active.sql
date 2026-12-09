create or replace function public.handle_new_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
  requested_role_value text := coalesce(new.raw_user_meta_data ->> 'requested_role', 'karyawan');
  profile_role text;
  owner_exists boolean;
  first_auth_user boolean;
  bootstrap_owner boolean := false;
  bootstrap_admin boolean := false;
begin
  -- Accounts created by the Admin API are confirmed when they are created.
  -- Keep the confirmation trigger for invitations created by older app versions.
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
    if requested_role_value = 'pemilik'
      and new.raw_user_meta_data ->> 'bootstrap_owner' = 'true' then
      bootstrap_owner := true;
    else
      select not exists (select 1 from public.profiles)
        and not exists (select 1 from auth.users u where u.id <> new.id)
        into first_auth_user;
      if first_auth_user then
        bootstrap_admin := true;
        requested_role_value := 'admin';
      else
        raise exception 'Buat akun Pemilik pertama dari dashboard Admin sebelum membuat akun lain.';
      end if;
    end if;
  elsif requested_role_value = 'pemilik' then
    raise exception 'Akun Pemilik sudah tersedia.';
  end if;

  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));
  profile_role := case
    when bootstrap_owner then 'pemilik'
    when bootstrap_admin then 'admin'
    else requested_role_value
  end;

  insert into public.profiles as current_profile (
    id, email, name, role, requested_role, approved, frozen,
    approved_by_admin, approved_by_owner
  ) values (
    new.id,
    lower(new.email),
    profile_name,
    profile_role,
    requested_role_value,
    true,
    false,
    true,
    true
  )
  on conflict (id) do update
    set email = excluded.email,
        name = excluded.name,
        role = case when current_profile.frozen then current_profile.role else excluded.role end,
        requested_role = case when current_profile.frozen then current_profile.requested_role else excluded.requested_role end,
        approved = case when current_profile.frozen then false else true end,
        approved_by_admin = case when current_profile.frozen then current_profile.approved_by_admin else true end,
        approved_by_owner = case when current_profile.frozen then current_profile.approved_by_owner else true end,
        updated_at = now();

  return new;
end;
$$;

-- Activate already confirmed accounts under the new Admin-managed account flow.
update public.profiles p
set role = p.requested_role,
    approved = true,
    approved_by_admin = true,
    approved_by_owner = true,
    updated_at = now()
from auth.users u
where u.id = p.id
  and u.email_confirmed_at is not null
  and not p.frozen
  and p.requested_role in ('pemilik', 'admin', 'karyawan');
