-- Tabel katalog kasir dipisahkan dari public.produk yang dipakai data DS.
create table if not exists public.katalog_produk (
  id text primary key,
  nama text not null,
  deskripsi text not null default '',
  kategori text not null default 'Makanan',
  harga numeric(12, 2) not null default 0,
  harga_gofood numeric(12, 2),
  harga_grabfood numeric(12, 2),
  harga_shopeefood numeric(12, 2),
  stok integer not null default 0,
  satuan text not null default 'porsi',
  dibekukan boolean not null default false,
  diperbarui text not null default '',
  foto text not null default '',
  ikon text not null default '🍽️',
  created_at timestamptz not null default now()
);

alter table public.katalog_produk enable row level security;
grant select, insert, update, delete on public.katalog_produk to anon, authenticated;

drop policy if exists "Aplikasi kasir dapat mengelola katalog produk" on public.katalog_produk;
create policy "Aplikasi kasir dapat mengelola katalog produk"
  on public.katalog_produk
  for all
  to anon, authenticated
  using (true)
  with check (true);
