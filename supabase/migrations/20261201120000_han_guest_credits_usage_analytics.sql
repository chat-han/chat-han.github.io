-- Han guest credits and usage analytics.
-- Guest credits are reserved atomically in UTC and released when the model call fails.

create table if not exists public.han_guest_usage (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists han_guest_usage_created_idx on public.han_guest_usage(created_at);
create index if not exists han_guest_usage_ip_created_idx on public.han_guest_usage(ip_hash,created_at);
alter table public.han_guest_usage enable row level security;

create or replace function public.han_guest_reserve_credit(p_ip_hash text)
returns table(allowed boolean,shared_used integer,ip_used integer,reservation_id uuid,reset_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare shared_count integer; ip_count integer; new_id uuid; day_start timestamptz;
begin
 if p_ip_hash is null or length(p_ip_hash)<32 or length(p_ip_hash)>128 then raise exception 'Invalid guest fingerprint'; end if;
 day_start := date_trunc('day',now() at time zone 'utc') at time zone 'utc';
 perform pg_advisory_xact_lock(hashtext('han-guest-pool:'||day_start::text));
 select count(*)::integer into shared_count from public.han_guest_usage where created_at>=day_start;
 select count(*)::integer into ip_count from public.han_guest_usage where ip_hash=p_ip_hash and created_at>=day_start;
 if shared_count>=500 or ip_count>=30 then
   return query select false,shared_count,ip_count,null::uuid,day_start+interval '1 day'; return;
 end if;
 insert into public.han_guest_usage(ip_hash) values(p_ip_hash) returning id into new_id;
 return query select true,shared_count+1,ip_count+1,new_id,day_start+interval '1 day';
end $$;

create or replace function public.han_guest_release_credit(p_reservation_id uuid)
returns void language sql security definer set search_path=public as $$
 delete from public.han_guest_usage where id=p_reservation_id;
$$;

create or replace function public.han_user_usage_summary()
returns table(lifetime_messages bigint,used_24h bigint,daily_usage jsonb)
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required'; end if;
 return query
 select
   (select count(*) from public.rangers_ai_usage u where u.user_id=uid)::bigint,
   (select count(*) from public.rangers_ai_usage u where u.user_id=uid and u.created_at>=now()-interval '24 hours')::bigint,
   coalesce((select jsonb_agg(jsonb_build_object('day',d.day,'messages',coalesce(x.n,0)) order by d.day)
     from generate_series((current_date-29)::timestamp,current_date::timestamp,interval '1 day') d(day)
     left join (select (created_at at time zone 'utc')::date day,count(*)::bigint n from public.rangers_ai_usage where user_id=uid and created_at>=now()-interval '30 days' group by 1) x on x.day=d.day::date), '[]'::jsonb);
end $$;

create or replace function public.han_admin_usage_summary()
returns table(account_messages_today bigint,guest_messages_today bigint,guest_unique_ips_today bigint,account_lifetime_messages bigint,guest_lifetime_messages bigint,guest_pool_limit integer,guest_ip_limit integer)
language plpgsql security definer set search_path=public as $$
declare today_start timestamptz:=date_trunc('day',now() at time zone 'utc') at time zone 'utc';
begin
 if public.current_user_role() not in ('owner','co_owner','admin') then raise exception 'Not authorized'; end if;
 return query select
  (select count(*) from public.rangers_ai_usage where created_at>=today_start)::bigint,
  (select count(*) from public.han_guest_usage where created_at>=today_start)::bigint,
  (select count(distinct ip_hash) from public.han_guest_usage where created_at>=today_start)::bigint,
  (select count(*) from public.rangers_ai_usage)::bigint,
  (select count(*) from public.han_guest_usage)::bigint,
  500,30;
end $$;

create or replace function public.han_admin_usage_daily(p_days integer default 30)
returns table(day date,account_messages bigint,guest_messages bigint,guest_unique_ips bigint)
language plpgsql security definer set search_path=public as $$
begin
 if public.current_user_role() not in ('owner','co_owner','admin') then raise exception 'Not authorized'; end if;
 if p_days<1 or p_days>90 then raise exception 'Days must be between 1 and 90'; end if;
 return query
 select d.day::date,
  coalesce(a.n,0)::bigint,coalesce(g.n,0)::bigint,coalesce(g.ips,0)::bigint
 from generate_series((current_date-(p_days-1))::timestamp,current_date::timestamp,interval '1 day') d(day)
 left join (select (created_at at time zone 'utc')::date day,count(*) n from public.rangers_ai_usage where created_at>=now()-(p_days||' days')::interval group by 1) a on a.day=d.day::date
 left join (select (created_at at time zone 'utc')::date day,count(*) n,count(distinct ip_hash) ips from public.han_guest_usage where created_at>=now()-(p_days||' days')::interval group by 1) g on g.day=d.day::date
 order by d.day;
end $$;

revoke all on function public.han_guest_reserve_credit(text),public.han_guest_release_credit(uuid) from public,anon,authenticated;
grant execute on function public.han_guest_reserve_credit(text),public.han_guest_release_credit(uuid) to service_role;
grant execute on function public.han_user_usage_summary() to authenticated;
grant execute on function public.han_admin_usage_summary(),public.han_admin_usage_daily(integer) to authenticated;
