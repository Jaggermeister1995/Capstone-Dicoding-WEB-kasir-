-- Metadata akun kasir agar riwayat pesanan karyawan dapat difilter dengan benar.
alter table public.transaksi
  add column if not exists employee_email text,
  add column if not exists employee_name text;

create index if not exists transaksi_employee_email_idx
  on public.transaksi (employee_email)
  where employee_email is not null;
