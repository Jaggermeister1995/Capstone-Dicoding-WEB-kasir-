alter table public.transaksi
  add column if not exists employee_email text,
  add column if not exists employee_name text;

create index if not exists transaksi_employee_email_lower_idx
  on public.transaksi (lower(employee_email))
  where employee_email is not null;
