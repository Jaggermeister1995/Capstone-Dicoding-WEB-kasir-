grant delete on public.ai_activity to authenticated;

drop policy if exists ai_activity_owner_delete on public.ai_activity;
create policy ai_activity_owner_delete
  on public.ai_activity
  for delete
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

notify pgrst, 'reload schema';
