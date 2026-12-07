-- Only approved, unfrozen Supabase Auth profiles may use the cashier data API.
create or replace function public.is_active_cashier_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
  );
$$;

revoke all on function public.is_active_cashier_user() from public;
grant execute on function public.is_active_cashier_user() to authenticated;

-- Replace any earlier permissive policies before installing the active-profile rules.
alter table public.katalog_produk enable row level security;
do $$
declare policy_row record;
begin
  for policy_row in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'katalog_produk'
  loop
    execute format('drop policy if exists %I on public.katalog_produk', policy_row.policyname);
  end loop;
end;
$$;
revoke all on public.katalog_produk from anon, public;
grant select, insert, update, delete on public.katalog_produk to authenticated;

drop policy if exists "Active accounts can read catalog" on public.katalog_produk;
create policy "Active accounts can read catalog"
  on public.katalog_produk for select to authenticated
  using ((select public.is_active_cashier_user()));

drop policy if exists "Owners can insert catalog" on public.katalog_produk;
create policy "Owners can insert catalog"
  on public.katalog_produk for insert to authenticated
  with check ((select public.is_active_account_manager()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'pemilik'
  ));

drop policy if exists "Owners can update catalog" on public.katalog_produk;
create policy "Owners can update catalog"
  on public.katalog_produk for update to authenticated
  using ((select public.is_active_account_manager()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'pemilik'
  ))
  with check ((select public.is_active_account_manager()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'pemilik'
  ));

drop policy if exists "Owners can delete catalog" on public.katalog_produk;
create policy "Owners can delete catalog"
  on public.katalog_produk for delete to authenticated
  using ((select public.is_active_account_manager()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'pemilik'
  ));

alter table public.transaksi enable row level security;
do $$
declare policy_row record;
begin
  for policy_row in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'transaksi'
  loop
    execute format('drop policy if exists %I on public.transaksi', policy_row.policyname);
  end loop;
end;
$$;
revoke all on public.transaksi from anon, public;
grant select, insert, delete on public.transaksi to authenticated;

drop policy if exists "Active accounts can read transactions" on public.transaksi;
create policy "Active accounts can read transactions"
  on public.transaksi for select to authenticated
  using (
    (select public.is_active_account_manager())
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'karyawan'
        and p.approved
        and not p.frozen
        and (
          lower(coalesce(employee_email, '')) = lower(p.email)
          or (
            employee_email is null
            and lower(coalesce(employee_name, '')) = lower(p.name)
          )
        )
    )
  );

drop policy if exists "Active accounts can insert transactions" on public.transaksi;
create policy "Active accounts can insert transactions"
  on public.transaksi for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.approved
        and not p.frozen
        and (
          p.role in ('pemilik', 'admin')
          or (
            lower(coalesce(employee_email, '')) = lower(p.email)
            and lower(coalesce(employee_name, '')) = lower(p.name)
          )
        )
    )
  );

drop policy if exists "Account managers can delete transactions" on public.transaksi;
create policy "Account managers can delete transactions"
  on public.transaksi for delete to authenticated
  using ((select public.is_active_account_manager()));

-- Do not permit ID allocation before a user has signed in.
revoke all on function public.next_transaksi_id() from anon, public;
grant execute on function public.next_transaksi_id() to authenticated;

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
  target_role text;
  target_requested_role text;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.approved
    and not p.frozen;

  if actor_role is null or actor_role not in ('pemilik', 'admin') then
    raise exception 'Hanya Pemilik atau Admin aktif yang dapat meninjau akun.';
  end if;
  if target_user_id = (select auth.uid()) then
    raise exception 'Akun tidak dapat meninjau atau menyetujui dirinya sendiri.';
  end if;
  if approved_role not in ('pemilik', 'admin', 'karyawan') then
    raise exception 'Role akun tidak valid.';
  end if;

  select p.role, p.requested_role into target_role, target_requested_role
  from public.profiles p
  where p.id = target_user_id;
  if not found then
    raise exception 'Profil akun tidak ditemukan.';
  end if;

  if actor_role = 'admin' and (
    approved_role <> 'karyawan'
    or target_role in ('pemilik', 'admin')
    or target_requested_role in ('pemilik', 'admin')
  ) then
    raise exception 'Admin hanya dapat menyetujui akun Karyawan. Hanya Pemilik yang dapat mengelola role Admin atau Pemilik.';
  end if;

  update public.profiles
    set role = approved_role,
        approved = should_approve,
        updated_at = now()
    where id = target_user_id;
end;
$$;

revoke all on function public.review_auth_account(uuid, text, boolean) from public;
grant execute on function public.review_auth_account(uuid, text, boolean) to authenticated;
