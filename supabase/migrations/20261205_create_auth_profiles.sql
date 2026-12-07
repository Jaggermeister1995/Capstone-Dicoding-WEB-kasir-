-- Public profile and authorization state for accounts managed by Supabase Auth.
-- Only the initial owner account is bootstrapped. Other signups remain pending
-- until their requested role is approved through the verification matrix.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null default '',
  role text not null default 'karyawan'
    check (role in ('pemilik', 'admin', 'karyawan')),
  requested_role text not null default 'karyawan'
    check (requested_role in ('pemilik', 'admin', 'karyawan')),
  approved boolean not null default false,
  frozen boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_role_approved_idx
  on public.profiles (role, approved, frozen);

create or replace function public.is_active_account_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('pemilik', 'admin')
      and p.approved
      and not p.frozen
  );
$$;

revoke all on function public.is_active_account_manager() from public;
grant execute on function public.is_active_account_manager() to authenticated;

create or replace function public.handle_new_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
  profile_role text := 'karyawan';
  profile_requested_role text := 'karyawan';
  profile_approved boolean := false;
begin
  profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1));

  if lower(coalesce(new.email, '')) = 'pemilik@gmail.com' then
    profile_name := coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), 'pemilik');
    profile_role := 'pemilik';
    profile_requested_role := 'pemilik';
    profile_approved := true;
  else
    profile_requested_role := case
      when new.raw_user_meta_data ->> 'requested_role' in ('pemilik', 'admin', 'karyawan')
        then new.raw_user_meta_data ->> 'requested_role'
      else 'karyawan'
    end;
  end if;

  insert into public.profiles (id, email, name, role, requested_role, approved)
  values (new.id, lower(new.email), profile_name, profile_role, profile_requested_role, profile_approved)
  on conflict (id) do update
    set email = excluded.email,
        name = excluded.name,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_auth_profile();

-- Backfill the bootstrap owner and the previously selected accounts. The
-- admin and employee accounts keep their requested role but remain pending.
insert into public.profiles (id, email, name, role, requested_role, approved)
select
  u.id,
  lower(u.email),
  account.name,
  case when account.email = 'pemilik@gmail.com' then account.role else 'karyawan' end,
  account.role,
  account.email = 'pemilik@gmail.com'
from auth.users u
join (values
  ('pemilik@gmail.com', 'pemilik', 'pemilik'),
  ('admin@gmail.com', 'admin_web', 'admin'),
  ('karyawan_1@gmail.com', 'karyawan_1', 'karyawan'),
  ('karyawan_2@gmail.com', 'karyawan_2', 'karyawan')
) as account(email, name, role) on lower(u.email) = account.email
on conflict (id) do update
  set email = excluded.email,
      name = excluded.name,
      role = excluded.role,
      requested_role = excluded.requested_role,
      approved = excluded.approved,
      updated_at = now();

create or replace function public.handle_auth_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
      set email = lower(new.email), updated_at = now()
      where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_email_changed_profile on auth.users;
create trigger on_auth_email_changed_profile
  after update of email on auth.users
  for each row execute function public.handle_auth_email_change();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Account managers can read profiles" on public.profiles;
create policy "Account managers can read profiles"
  on public.profiles for select to authenticated
  using ((select public.is_active_account_manager()));

drop policy if exists "Users can update their own display name" on public.profiles;
create policy "Users can update their own display name"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create or replace function public.review_auth_account(
  target_user_id uuid,
  approved_role text,
  should_approve boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.approved
    and not p.frozen;

  if actor_role is null or actor_role not in ('pemilik', 'admin') then
    raise exception 'Hanya Pemilik atau Admin aktif yang dapat meninjau akun.';
  end if;
  if approved_role not in ('pemilik', 'admin', 'karyawan') then
    raise exception 'Role akun tidak valid.';
  end if;
  if actor_role = 'admin' and approved_role in ('pemilik', 'admin') then
    raise exception 'Hanya Pemilik yang dapat memberikan role Pemilik atau Admin.';
  end if;

  update public.profiles
    set role = approved_role,
        approved = should_approve,
        updated_at = now()
    where id = target_user_id;

  if not found then
    raise exception 'Profil akun tidak ditemukan.';
  end if;
end;
$$;

revoke all on function public.review_auth_account(uuid, text, boolean) from public;
grant execute on function public.review_auth_account(uuid, text, boolean) to authenticated;
