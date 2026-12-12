begin;

revoke all on table public.transaksi from public, anon;
revoke update on table public.transaksi from authenticated;
grant select, insert, delete on table public.transaksi to authenticated;

alter table public.transaksi enable row level security;

drop policy if exists transaksi_active_select on public.transaksi;
drop policy if exists transaksi_active_insert on public.transaksi;
drop policy if exists transaksi_manager_delete on public.transaksi;

create policy transaksi_active_select
on public.transaksi
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and (
        p.role in ('pemilik', 'admin')
        or (
          p.role = 'karyawan'
          and lower(btrim(p.email)) = lower(btrim(transaksi.employee_email))
        )
      )
  )
);

create policy transaksi_active_insert
on public.transaksi
for insert
to authenticated
with check (
  employee_email is not null
  and exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role in ('pemilik', 'admin', 'karyawan')
      and lower(btrim(p.email)) = lower(btrim(transaksi.employee_email))
  )
);

create policy transaksi_manager_delete
on public.transaksi
for delete
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role in ('pemilik', 'admin')
  )
);

create sequence if not exists public.transaksi_order_seq;
revoke all on sequence public.transaksi_order_seq from public, anon;
grant usage, select on sequence public.transaksi_order_seq to authenticated;

do $migration$
declare
  greatest_existing bigint;
  sequence_value bigint;
  sequence_called boolean;
  next_sequence_value bigint;
begin
  select coalesce(max(substring(id_transaksi from '^TRX-([0-9]+)$')::bigint), 0)
    into greatest_existing
  from public.transaksi
  where id_transaksi ~ '^TRX-[0-9]+$';

  select last_value, is_called
    into sequence_value, sequence_called
  from public.transaksi_order_seq;

  next_sequence_value := case
    when sequence_called then sequence_value + 1
    else sequence_value
  end;

  if next_sequence_value <= greatest_existing then
    perform setval(
      'public.transaksi_order_seq'::regclass,
      greatest_existing + 1,
      false
    );
  end if;
end
$migration$;

create or replace function public.next_transaksi_id()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  actor_role text;
begin
  select p.role
    into actor_role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.approved
    and not p.frozen;

  if actor_role is null or actor_role not in ('pemilik', 'admin', 'karyawan') then
    raise exception 'Akun aktif diperlukan.';
  end if;

  return 'TRX-' || lpad(nextval('public.transaksi_order_seq'::regclass)::text, 4, '0');
end
$function$;

revoke all on function public.next_transaksi_id() from public, anon;
grant execute on function public.next_transaksi_id() to authenticated;

revoke all on table public.katalog_produk from public, anon;
grant select, insert, update, delete on table public.katalog_produk to authenticated;

alter table public.katalog_produk enable row level security;

drop policy if exists "Aplikasi kasir dapat mengelola katalog produk" on public.katalog_produk;
drop policy if exists katalog_produk_active_select on public.katalog_produk;
drop policy if exists katalog_produk_owner_insert on public.katalog_produk;
drop policy if exists katalog_produk_owner_update on public.katalog_produk;
drop policy if exists katalog_produk_owner_delete on public.katalog_produk;

create policy katalog_produk_active_select
on public.katalog_produk
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role in ('pemilik', 'admin', 'karyawan')
  )
);

create policy katalog_produk_owner_insert
on public.katalog_produk
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role = 'pemilik'
  )
);

create policy katalog_produk_owner_update
on public.katalog_produk
for update
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role = 'pemilik'
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role = 'pemilik'
  )
);

create policy katalog_produk_owner_delete
on public.katalog_produk
for delete
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.approved
      and not p.frozen
      and p.role = 'pemilik'
  )
);

commit;
