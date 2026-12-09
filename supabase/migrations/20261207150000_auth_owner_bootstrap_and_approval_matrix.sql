alter table public.profiles
  add column if not exists approved_by_admin boolean not null default false,
  add column if not exists approved_by_owner boolean not null default false;

create or replace function public.auth_signup_status(requested_role text)
returns table (allowed boolean, bootstrap_owner boolean, message text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_exists boolean;
begin
  if requested_role is null or requested_role not in ('pemilik', 'admin', 'karyawan') then
    return query select false, false, 'Role akun tidak valid.'::text;
    return;
  end if;

  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'pemilik'
      and p.approved
      and u.email_confirmed_at is not null
  ) into owner_exists;

  if not owner_exists and requested_role <> 'pemilik' then
    return query select false, false, 'Daftarkan dan verifikasi akun Pemilik terlebih dahulu.'::text;
    return;
  end if;

  return query select true, not owner_exists, null::text;
end;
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
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'pemilik'
      and p.approved
      and u.email_confirmed_at is not null
  ) into owner_exists;

  if not owner_exists then
    if requested_role_value <> 'pemilik' then
      raise exception 'Daftarkan dan verifikasi akun Pemilik terlebih dahulu.';
    end if;
    if new.confirmation_sent_at is null then
      raise exception 'Aktifkan konfirmasi email Supabase agar Pemilik pertama dapat diverifikasi dengan OTP.';
    end if;
    bootstrap_owner := true;
  end if;

  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));

  insert into public.profiles as current_profile (
    id, email, name, role, requested_role, approved, frozen,
    approved_by_admin, approved_by_owner
  ) values (
    new.id,
    lower(new.email),
    profile_name,
    case when bootstrap_owner then 'pemilik' else 'karyawan' end,
    requested_role_value,
    bootstrap_owner,
    false,
    bootstrap_owner,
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

drop function if exists public.review_auth_account(uuid, text, boolean);
drop function if exists public.review_auth_account(uuid, text);

create or replace function public.review_auth_account(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
  target_requested_role text;
  admin_approval boolean;
  owner_approval boolean;
  fully_approved boolean;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.approved
    and not p.frozen;

  if actor_role is null or actor_role not in ('pemilik', 'admin') then
    raise exception 'Hanya Pemilik atau Admin aktif yang dapat menyetujui akun.';
  end if;
  if target_user_id = (select auth.uid()) then
    raise exception 'Akun tidak dapat menyetujui dirinya sendiri.';
  end if;

  select p.requested_role, p.approved_by_admin, p.approved_by_owner
    into target_requested_role, admin_approval, owner_approval
  from public.profiles p
  where p.id = target_user_id and not p.frozen;
  if not found then
    raise exception 'Profil akun tidak ditemukan atau sedang dibekukan.';
  end if;

  if target_requested_role = 'karyawan' then
    if actor_role = 'admin' then admin_approval := true; end if;
    if actor_role = 'pemilik' then owner_approval := true; end if;
    fully_approved := admin_approval and owner_approval;
  elsif target_requested_role in ('admin', 'pemilik') then
    if actor_role <> 'pemilik' then
      raise exception 'Permintaan role Admin atau Pemilik hanya dapat disetujui Pemilik.';
    end if;
    owner_approval := true;
    fully_approved := true;
  else
    raise exception 'Role yang diminta tidak valid.';
  end if;

  update public.profiles
  set approved_by_admin = admin_approval,
      approved_by_owner = owner_approval,
      approved = fully_approved,
      role = case when fully_approved then target_requested_role else 'karyawan' end,
      updated_at = now()
  where id = target_user_id;
end;
$$;

revoke all on function public.review_auth_account(uuid) from public;
grant execute on function public.review_auth_account(uuid) to authenticated;
