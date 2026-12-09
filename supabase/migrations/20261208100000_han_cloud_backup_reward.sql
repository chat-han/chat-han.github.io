-- Replace the Google Drive setup and reward with a reward for the first
-- successful upload to the user's private Han Cloud.

create table if not exists public.han_cloud_backup_rewards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  awarded_at timestamptz not null default now()
);
alter table public.han_cloud_backup_rewards enable row level security;
revoke all on public.han_cloud_backup_rewards from public, anon, authenticated;
grant select on public.han_cloud_backup_rewards to service_role;

-- Keep a previously earned backup reward when upgrading from the earlier
-- Drive-based version.
do $$
begin
  if to_regclass('public.han_drive_backup_rewards') is not null then
    execute 'insert into public.han_cloud_backup_rewards(user_id) select user_id from public.han_drive_backup_rewards on conflict do nothing';
  end if;
end $$;

-- Existing Han Cloud uploads also count as a completed backup.
insert into public.han_cloud_backup_rewards(user_id)
select distinct user_id from public.han_user_documents
on conflict (user_id) do nothing;

create or replace function public.han_award_cloud_backup_reward()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.han_cloud_backup_rewards(user_id)
  values (new.user_id)
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists han_user_documents_backup_reward on public.han_user_documents;
create trigger han_user_documents_backup_reward
after insert on public.han_user_documents
for each row execute function public.han_award_cloud_backup_reward();

revoke all on function public.han_award_cloud_backup_reward() from public, anon, authenticated;

drop function if exists public.han_claim_drive_backup_bonus(uuid, text);
drop table if exists public.han_drive_backup_rewards;

