create table if not exists public.app_shared_store (
  id boolean primary key default true check (id),
  shared jsonb not null default '{}'::jsonb,
  initialized boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.app_shared_store (id) values (true) on conflict (id) do nothing;

alter table public.app_shared_store enable row level security;
revoke all on public.app_shared_store from anon, authenticated;

create or replace function public.app_shared_get_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_role text;
  state_row public.app_shared_store%rowtype;
  visible_shared jsonb;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid()) and p.approved and not p.frozen;
  if actor_role is null then raise exception 'Akun aktif diperlukan.'; end if;

  select * into state_row from public.app_shared_store where id = true;
  visible_shared := state_row.shared;
  if actor_role not in ('pemilik', 'admin') then
    visible_shared := visible_shared - array[
      'webkasir_users',
      'webkasir_admin_recovery_requests',
      'webkasir_account_change_requests',
      'webkasir_password_requests'
    ];
  end if;
  return jsonb_build_object('sharedInitialized', state_row.initialized, 'shared', visible_shared);
end;
$$;

create or replace function public.app_shared_bootstrap(initial_shared jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
  clean_shared jsonb;
  state_row public.app_shared_store%rowtype;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid()) and p.approved and not p.frozen;
  if actor_role is null or actor_role not in ('pemilik', 'admin') then
    raise exception 'Hanya Pemilik atau Admin yang dapat menginisialisasi data bersama.';
  end if;
  if jsonb_typeof(initial_shared) <> 'object' then raise exception 'Data bersama harus berupa objek.'; end if;

  select coalesce(jsonb_object_agg(item.key, item.value), '{}'::jsonb) into clean_shared
  from jsonb_each(initial_shared) item
  where item.key ~ '^webkasir_(?!session$|email$|transactions$|products$)[a-z0-9_]+$'
    and jsonb_typeof(item.value) = 'string';

  select * into state_row from public.app_shared_store where id = true for update;
  if state_row.initialized then raise exception 'Data bersama sudah diinisialisasi.'; end if;
  update public.app_shared_store
  set shared = clean_shared, initialized = true, updated_at = now()
  where id = true;
  return jsonb_build_object('sharedInitialized', true, 'shared', clean_shared);
end;
$$;

create or replace function public.app_shared_write(item_key text, item_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid()) and p.approved and not p.frozen;
  if actor_role is null then raise exception 'Akun aktif diperlukan.'; end if;
  if item_key !~ '^webkasir_(?!session$|email$|transactions$|products$)[a-z0-9_]+$' then
    raise exception 'Data ini tidak dapat disinkronkan.';
  end if;
  if item_key in ('webkasir_users', 'webkasir_admin_recovery_requests', 'webkasir_account_change_requests', 'webkasir_password_requests')
    and actor_role not in ('pemilik', 'admin') then
    raise exception 'Data akun hanya dapat dikelola Pemilik atau Admin.';
  end if;
  update public.app_shared_store
  set shared = jsonb_set(shared, array[item_key], to_jsonb(item_value), true), initialized = true, updated_at = now()
  where id = true;
end;
$$;

create or replace function public.app_shared_delete(item_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
begin
  select p.role into actor_role
  from public.profiles p
  where p.id = (select auth.uid()) and p.approved and not p.frozen;
  if actor_role is null then raise exception 'Akun aktif diperlukan.'; end if;
  if item_key = 'webkasir_products' then
    if actor_role not in ('pemilik', 'admin') then raise exception 'Hanya Pemilik atau Admin yang dapat membersihkan data produk lama.'; end if;
  elsif item_key !~ '^webkasir_(?!session$|email$|transactions$|products$)[a-z0-9_]+$' then
    raise exception 'Data ini tidak dapat disinkronkan.';
  end if;
  if item_key in ('webkasir_users', 'webkasir_admin_recovery_requests', 'webkasir_account_change_requests', 'webkasir_password_requests')
    and actor_role not in ('pemilik', 'admin') then
    raise exception 'Data akun hanya dapat dikelola Pemilik atau Admin.';
  end if;
  update public.app_shared_store
  set shared = shared - item_key, initialized = true, updated_at = now()
  where id = true;
end;
$$;

revoke all on function public.app_shared_get_state() from public, anon;
revoke all on function public.app_shared_bootstrap(jsonb) from public, anon;
revoke all on function public.app_shared_write(text, text) from public, anon;
revoke all on function public.app_shared_delete(text) from public, anon;
grant execute on function public.app_shared_get_state() to authenticated;
grant execute on function public.app_shared_bootstrap(jsonb) to authenticated;
grant execute on function public.app_shared_write(text, text) to authenticated;
grant execute on function public.app_shared_delete(text) to authenticated;
