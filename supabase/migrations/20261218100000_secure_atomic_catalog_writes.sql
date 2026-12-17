begin;

revoke insert on table public.transaksi from authenticated;
drop policy if exists transaksi_active_insert on public.transaksi;

create or replace function public.replace_katalog_produk(
  p_products jsonb,
  p_previous_stocks jsonb default '{}'::jsonb,
  p_previous_ids jsonb default '[]'::jsonb
)
returns setof public.katalog_produk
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

  if actor_role is distinct from 'pemilik' then
    raise exception 'Hanya Pemilik aktif yang dapat mengubah katalog.';
  end if;

  if coalesce(jsonb_typeof(p_products), 'null') <> 'array'
    or jsonb_typeof(coalesce(p_previous_stocks, '{}'::jsonb)) <> 'object'
    or jsonb_typeof(coalesce(p_previous_ids, '[]'::jsonb)) <> 'array' then
    raise exception 'Data katalog tidak valid.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_products) as submitted(
      id text,
      nama text,
      harga numeric,
      stok numeric,
      jenis_menu text
    )
    where nullif(btrim(submitted.id), '') is null
      or nullif(btrim(submitted.nama), '') is null
      or submitted.harga is null or submitted.harga < 0
      or submitted.stok is null or submitted.stok < 0
      or submitted.jenis_menu not in ('satuan', 'paket')
  ) then
    raise exception 'Produk memiliki nama, harga, stok, atau jenis menu yang tidak valid.';
  end if;

  lock table public.katalog_produk in share row exclusive mode;

  insert into public.katalog_produk as current_product (
    id, nama, deskripsi, kategori, harga, harga_gofood, harga_grabfood,
    harga_shopeefood, stok, satuan, jenis_menu, komposisi, dibekukan,
    diperbarui, foto, ikon
  )
  select
    submitted.id,
    coalesce(submitted.nama, ''),
    coalesce(submitted.deskripsi, ''),
    coalesce(submitted.kategori, 'Makanan'),
    coalesce(submitted.harga, 0),
    submitted.harga_gofood,
    submitted.harga_grabfood,
    submitted.harga_shopeefood,
    coalesce(submitted.stok, 0),
    coalesce(submitted.satuan, 'porsi'),
    coalesce(submitted.jenis_menu, 'satuan'),
    coalesce(submitted.komposisi, '[]'::jsonb),
    coalesce(submitted.dibekukan, false),
    coalesce(submitted.diperbarui, ''),
    coalesce(submitted.foto, ''),
    coalesce(submitted.ikon, '🍽️')
  from jsonb_to_recordset(p_products) as submitted(
    id text,
    nama text,
    deskripsi text,
    kategori text,
    harga numeric,
    harga_gofood numeric,
    harga_grabfood numeric,
    harga_shopeefood numeric,
    stok numeric,
    satuan text,
    jenis_menu text,
    komposisi jsonb,
    dibekukan boolean,
    diperbarui text,
    foto text,
    ikon text
  )
  on conflict (id) do update set
    nama = excluded.nama,
    deskripsi = excluded.deskripsi,
    kategori = excluded.kategori,
    harga = excluded.harga,
    harga_gofood = excluded.harga_gofood,
    harga_grabfood = excluded.harga_grabfood,
    harga_shopeefood = excluded.harga_shopeefood,
    stok = case
      when current_product.jenis_menu = 'satuan'
        and p_previous_stocks ? current_product.id::text
        and current_product.stok is distinct from (p_previous_stocks ->> current_product.id::text)::numeric
        and excluded.stok = (p_previous_stocks ->> current_product.id::text)::numeric
        then current_product.stok
      else excluded.stok
    end,
    satuan = excluded.satuan,
    jenis_menu = excluded.jenis_menu,
    komposisi = excluded.komposisi,
    dibekukan = excluded.dibekukan,
    diperbarui = excluded.diperbarui,
    foto = excluded.foto,
    ikon = excluded.ikon;

  delete from public.katalog_produk existing_product
  where existing_product.id::text in (
    select jsonb_array_elements_text(coalesce(p_previous_ids, '[]'::jsonb))
  )
    and not exists (
      select 1
      from jsonb_to_recordset(p_products) as submitted(id text)
      where submitted.id = existing_product.id::text
    );

  return query
  select saved_product.*
  from public.katalog_produk saved_product
  order by saved_product.nama;
end;
$function$;

revoke all on function public.replace_katalog_produk(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.replace_katalog_produk(jsonb, jsonb, jsonb) to authenticated;

commit;
