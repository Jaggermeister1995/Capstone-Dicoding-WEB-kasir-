begin;

revoke all on sequence public.transaksi_id_seq from public, anon;
grant usage, select on sequence public.transaksi_id_seq to authenticated;

commit;
