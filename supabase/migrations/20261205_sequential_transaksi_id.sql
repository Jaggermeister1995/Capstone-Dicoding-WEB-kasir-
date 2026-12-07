-- ID transaksi baru: TRX-000001, TRX-000002, dan seterusnya.
-- ID lama tidak diubah. Sequence dimulai setelah ID berurutan yang sudah ada.
create sequence if not exists public.transaksi_id_seq start with 1 increment by 1;

do $$
declare
  max_existing_id bigint;
  sequence_last_value bigint;
  sequence_was_called boolean;
begin
  select coalesce(max((substring(id_transaksi from '^TRX-([0-9]+)$'))::bigint), 0)
    into max_existing_id
  from public.transaksi;

  select last_value, is_called
    into sequence_last_value, sequence_was_called
  from public.transaksi_id_seq;

  if sequence_was_called then
    max_existing_id := greatest(max_existing_id, sequence_last_value);
  end if;

  perform setval('public.transaksi_id_seq', max_existing_id + 1, false);
end;
$$;

create or replace function public.next_transaksi_id()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_number bigint;
  number_text text;
begin
  next_number := nextval('public.transaksi_id_seq'::regclass);
  number_text := next_number::text;
  return 'TRX-' || lpad(number_text, greatest(6, length(number_text)), '0');
end;
$$;

revoke all on function public.next_transaksi_id() from public;
grant execute on function public.next_transaksi_id() to anon, authenticated;
