-- One-time bootstrap owner, followed by role-specific Supabase Auth approvals.
alter table public.profiles
  add column if not exists approved_by_admin boolean not null default false,
  add column if not exists approved_by_owner boolean not null default false;

-- Keep one initial owner so the Admin/Pemilik approval cycle can start.
update public.profiles
set name = coalesce(nullif(name, ''), 'pemilik'),
    role = 'pemilik',
    requested_role = 'pemilik',
    approved = true,
    approved_by_admin = true,
    approved_by_owner = true,
    updated_at = now()
where lower(email) = 'pemilik@gmail.com';

-- All other accounts must enter the new approval flow. Their requested role is
-- retained, but their effective role remains the least-privileged role until
-- the required approver(s) have approved them.
update public.profiles
set requested_role = case
      when requested_role in ('pemilik', 'admin', 'karyawan') then requested_role
      when role in ('pemilik', 'admin', 'karyawan') then role
      else 'karyawan'
    end,
    role = 'karyawan',
    approved = false,
    approved_by_admin = false,
    approved_by_owner = false,
    updated_at = now()
where lower(email) <> 'pemilik@gmail.com';

create or replace function public.handle_new_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
  profile_requested_role text := 'karyawan';
  is_bootstrap_owner boolean := lower(coalesce(new.email, '')) = 'pemilik@gmail.com';
begin
  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));
  if is_bootstrap_owner then
    profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), 'pemilik');
    profile_requested_role := 'pemilik';
  elsif new.raw_user_meta_data ->> 'requested_role' in ('pemilik', 'admin', 'karyawan') then
    profile_requested_role := new.raw_user_meta_data ->> 'requested_role';
  end if;

  insert into public.profiles (
    id, email, name, role, requested_role, approved, frozen,
    approved_by_admin, approved_by_owner
  ) values (
    new.id, lower(new.email), profile_name,
    case when is_bootstrap_owner then 'pemilik' else 'karyawan' end,
    profile_requested_role,
    is_bootstrap_owner,
    false,
    is_bootstrap_owner,
    is_bootstrap_owner
  )
  on conflict (id) do update
    set email = excluded.email,
        name = excluded.name,
        updated_at = now();
  return new;
end;
$$;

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
  where p.id = (select auth.uid()) and p.approved and not p.frozen;

  if actor_role not in ('pemilik', 'admin') or actor_role is null then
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
  elsif target_requested_role = 'admin' then
    if actor_role <> 'pemilik' then
      raise exception 'Permintaan role Admin hanya dapat disetujui Pemilik.';
    end if;
    owner_approval := true;
    fully_approved := true;
  elsif target_requested_role = 'pemilik' then
    if actor_role <> 'admin' then
      raise exception 'Permintaan role Pemilik hanya dapat disetujui Admin.';
    end if;
    admin_approval := true;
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
