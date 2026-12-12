create table if not exists public.ai_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (
    activity_type in ('ask', 'insights', 'facts', 'predict', 'reconcile')
  ),
  request jsonb not null default '{}'::jsonb,
  response jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists ai_activity_user_created_at_idx
  on public.ai_activity (user_id, created_at desc);

alter table public.ai_activity enable row level security;

revoke all on public.ai_activity from anon, authenticated;
grant select, insert on public.ai_activity to authenticated;

drop policy if exists ai_activity_owner_read on public.ai_activity;
create policy ai_activity_owner_read
  on public.ai_activity
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'pemilik'
        and p.approved is true
        and coalesce(p.frozen, false) is false
    )
  );

drop policy if exists ai_activity_owner_insert on public.ai_activity;
create policy ai_activity_owner_insert
  on public.ai_activity
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'pemilik'
        and p.approved is true
        and coalesce(p.frozen, false) is false
    )
  );

notify pgrst, 'reload schema';
