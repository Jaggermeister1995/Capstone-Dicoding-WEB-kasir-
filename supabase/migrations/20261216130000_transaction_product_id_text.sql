begin;

alter table public.transaksi
  drop constraint if exists transaksi_id_produk_fkey;

alter table public.transaksi
  alter column id_produk type text using id_produk::text;

commit;
