-- Extend the existing finance tables instead of introducing duplicate tables.
do $$
begin
  if to_regclass('public.pengaturan_toko') is null then
    raise exception 'Tabel public.pengaturan_toko belum ada.';
  end if;
  if to_regclass('public.pengeluaran') is null then
    raise exception 'Tabel public.pengeluaran belum ada.';
  end if;
  if to_regclass('public.profiles') is null then
    raise exception 'Tabel public.profiles belum ada.';
  end if;
end;
$$;

alter table public.pengaturan_toko
  add column if not exists qris_image text,
  add column if not exists bank_account jsonb;

alter table public.pengeluaran
  add column if not exists id_lama text;

update public.pengeluaran
set id_lama = 'db-' || id::text
where id_lama is null;

create unique index if not exists pengeluaran_id_lama_uidx
  on public.pengeluaran (id_lama);

alter table public.pengeluaran alter column id_lama set not null;

alter table public.pengaturan_toko enable row level security;
alter table public.pengeluaran enable row level security;

revoke all on public.pengaturan_toko from anon;
revoke all on public.pengeluaran from anon;
grant select on public.pengaturan_toko to authenticated;
grant update (qris_image, bank_account, updated_at) on public.pengaturan_toko to authenticated;
grant select, insert, update, delete on public.pengeluaran to authenticated;

drop policy if exists "Approved accounts can read store settings" on public.pengaturan_toko;
create policy "Approved accounts can read store settings"
  on public.pengaturan_toko for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approved and not p.frozen
  ));

drop policy if exists "Owner can update store payment settings" on public.pengaturan_toko;
create policy "Owner can update store payment settings"
  on public.pengaturan_toko for update to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'pemilik' and p.approved and not p.frozen
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'pemilik' and p.approved and not p.frozen
  ));

drop policy if exists "Owner manages operating expenses" on public.pengeluaran;
create policy "Owner manages operating expenses"
  on public.pengeluaran for all to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'pemilik' and p.approved and not p.frozen
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'pemilik' and p.approved and not p.frozen
  ));
