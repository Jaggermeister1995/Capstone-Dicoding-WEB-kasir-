grant select on public.pengaturan_toko to authenticated;
grant update (qris_image, bank_account, updated_at) on public.pengaturan_toko to authenticated;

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
