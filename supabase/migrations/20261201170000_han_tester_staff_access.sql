-- Allow Han staff (owner, co-owner, admin) into the private tester hub.
-- Regular members still require an approved Pro/Max beta application and lifetime plan.

create or replace function public.han_is_approved_tester()
returns boolean
language sql
stable
security definer
set search_path=public
as $$
  select
    exists (
      select 1
      from public.profiles p
      where p.id=auth.uid()
        and p.role in ('owner','co_owner','admin')
    )
    or exists (
      select 1
      from public.han_plan_applications a
      join public.profiles p on p.id=a.user_id
      where a.user_id=auth.uid()
        and a.status='approved'
        and a.requested_plan in ('pro','max')
        and p.han_plan in ('pro','max')
        and p.han_plan_lifetime=true
    );
$$;

revoke all on function public.han_is_approved_tester() from public, anon;
grant execute on function public.han_is_approved_tester() to authenticated;
