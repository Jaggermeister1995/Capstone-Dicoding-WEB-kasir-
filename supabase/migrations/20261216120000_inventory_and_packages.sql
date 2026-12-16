begin;

alter table public.katalog_produk
  add column if not exists jenis_menu text not null default 'satuan',
  add column if not exists komposisi jsonb not null default '[]'::jsonb;

alter table public.katalog_produk
  drop constraint if exists katalog_produk_jenis_menu_check;

alter table public.katalog_produk
  add constraint katalog_produk_jenis_menu_check
  check (jenis_menu in ('satuan', 'paket'));

alter table public.transaksi
  add column if not exists id_produk text;

alter table public.katalog_produk
  alter column stok type numeric(12, 3) using stok::numeric(12, 3);

update public.katalog_produk
set stok = 0,
    jenis_menu = 'satuan',
    komposisi = '[]'::jsonb;

create or replace function public.simpan_transaksi_dengan_stok(p_transaction jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  actor_role text;
  actor_email text;
  transaction_id text := coalesce(p_transaction->>'id_transaksi', '');
  employee_email text := lower(btrim(coalesce(p_transaction->>'employee_email', '')));
  item jsonb;
  component jsonb;
  product_id text;
  product_type text;
  composition jsonb;
  demand jsonb := '{}'::jsonb;
  demand_key text;
  demand_value jsonb;
  available_stock numeric;
  product_name text;
  quantity integer;
  component_quantity numeric;
begin
  select p.role, lower(btrim(p.email))
    into actor_role, actor_email
  from public.profiles p
  where p.id = actor_id
    and p.approved
    and not p.frozen;

  if actor_role is null or actor_role not in ('pemilik', 'admin', 'karyawan') then
    raise exception 'Akun aktif diperlukan untuk menyimpan pesanan.';
  end if;
  if employee_email = '' or employee_email <> actor_email then
    raise exception 'Identitas Karyawan tidak sesuai dengan sesi yang masuk.';
  end if;
  if transaction_id = '' or coalesce(jsonb_typeof(p_transaction->'items'), 'null') <> 'array'
    or jsonb_array_length(coalesce(p_transaction->'items', '[]'::jsonb)) = 0 then
    raise exception 'Pesanan belum memiliki nomor atau menu.';
  end if;

  if exists (select 1 from public.transaksi t where t.id_transaksi = transaction_id) then
    return jsonb_build_object('already_saved', true);
  end if;

  lock table public.katalog_produk in share row exclusive mode;

  if exists (select 1 from public.transaksi t where t.id_transaksi = transaction_id) then
    return jsonb_build_object('already_saved', true);
  end if;

  for item in select value from jsonb_array_elements(p_transaction->'items')
  loop
    product_id := coalesce(item->>'product_id', '');
    quantity := coalesce((item->>'qty')::integer, 0);
    if product_id = '' or quantity < 1 then
      raise exception 'Rincian pesanan tidak valid.';
    end if;

    select k.jenis_menu, k.komposisi
      into product_type, composition
    from public.katalog_produk k
    where k.id::text = product_id
      and not k.dibekukan;
    if not found then
      raise exception 'Menu tidak tersedia atau sedang dibekukan.';
    end if;

    if product_type = 'satuan' then
      demand := jsonb_set(
        demand,
        array[product_id],
        to_jsonb(coalesce((demand->>product_id)::numeric, 0) + quantity),
        true
      );
    else
      if jsonb_typeof(composition) <> 'array' or jsonb_array_length(composition) = 0 then
        raise exception 'Paket belum memiliki bahan penyusun.';
      end if;
      for component in select value from jsonb_array_elements(composition)
      loop
        product_id := coalesce(component->>'product_id', '');
        component_quantity := coalesce((component->>'quantity')::numeric, 0);
        if product_id = '' or component_quantity <= 0 then
          raise exception 'Komposisi paket tidak valid.';
        end if;
        demand := jsonb_set(
          demand,
          array[product_id],
          to_jsonb(coalesce((demand->>product_id)::numeric, 0) + quantity * component_quantity),
          true
        );
      end loop;
    end if;
  end loop;

  for demand_key, demand_value in
    select key, value from jsonb_each(demand) order by key
  loop
    select k.nama, k.stok, k.jenis_menu
      into product_name, available_stock, product_type
    from public.katalog_produk k
    where k.id::text = demand_key;
    if not found or product_type <> 'satuan' then
      raise exception 'Bahan penyusun paket tidak ditemukan.';
    end if;
    if available_stock < (demand_value #>> '{}')::numeric then
      raise exception 'Stok % tidak mencukupi. Tersedia %, dibutuhkan %.',
        product_name, available_stock, (demand_value #>> '{}')::numeric;
    end if;
  end loop;

  for demand_key, demand_value in select key, value from jsonb_each(demand)
  loop
    update public.katalog_produk
    set stok = stok - (demand_value #>> '{}')::numeric
    where id::text = demand_key;
  end loop;

  insert into public.transaksi (
    id_transaksi, tanggal, menu, jumlah, harga_satuan, total,
    kanal_penjualan, metode_pembayaran, employee_email, employee_name, id_produk
  )
  select
    transaction_id,
    (p_transaction->>'tanggal')::date,
    item->>'name',
    (item->>'qty')::integer,
    (item->>'price')::numeric,
    (item->>'qty')::integer * (item->>'price')::numeric,
    p_transaction->>'kanal_penjualan',
    p_transaction->>'metode_pembayaran',
    employee_email,
    p_transaction->>'employee_name',
    item->>'product_id'
  from jsonb_array_elements(p_transaction->'items') as item;

  return jsonb_build_object('already_saved', false);
end;
$function$;

revoke all on function public.simpan_transaksi_dengan_stok(jsonb) from public, anon;
grant execute on function public.simpan_transaksi_dengan_stok(jsonb) to authenticated;

commit;
