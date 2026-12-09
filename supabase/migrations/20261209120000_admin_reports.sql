-- Read-only administrative aggregates over retained records. No invented opening hours,
-- historical physical-occupancy inference, or personal information in the report.
begin;
create index reservations_report_created_idx on public.reservations(created_at);
create index room_action_events_report_time_idx on private.room_action_events(occurred_at);
create index room_relocations_report_decided_idx on private.room_relocations(decided_at) where status='completed';
create index room_relocations_report_segments_idx on private.room_relocations(reservation_id,decided_at,id) where status='completed';

create function private.admin_operations_report(p_start date,p_end date,p_building_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  stamp timestamptz:=statement_timestamp();
  today date:=(stamp at time zone 'Asia/Manila')::date;
  lower_bound timestamptz;
  upper_bound timestamptz;
  result jsonb;
begin
  perform private.require_inventory_admin();
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_end>today or p_start>p_end or p_start<today-365 or p_end-p_start>89 then
    raise exception using errcode='23514',message='INVALID_REPORT_RANGE';
  end if;
  if p_building_id is not null and not exists(select 1 from public.buildings where id=p_building_id) then
    raise exception using errcode='23514',message='REPORT_BUILDING_UNAVAILABLE';
  end if;
  lower_bound:=p_start::timestamp at time zone 'Asia/Manila';
  upper_bound:=least((p_end+1)::timestamp at time zone 'Asia/Manila',stamp);
  with
  selected_rooms as materialized (
    select r.id,r.code,r.name,r.building_id,r.active and b.active as active,b.name as building_name,b.campus_name
    from public.rooms r join public.buildings b on b.id=r.building_id
    where p_building_id is null or r.building_id=p_building_id
  ),
  days as (
    select p_start+i as day,(p_start+i)::timestamp at time zone 'Asia/Manila' as day_start,
      least((p_start+i+1)::timestamp at time zone 'Asia/Manila',stamp) as day_end
    from generate_series(0,p_end-p_start) i
  ),
  cohort as materialized (
    select r.status,r.academic_series_id,r.created_at
    from public.reservations r join selected_rooms s on s.id=coalesce(r.original_room_id,r.room_id)
    where r.created_at>=lower_bound and r.created_at<upper_bound
  ),
  -- Reconstruct assignment segments from completed relocations. A move before
  -- the session starts has zero source duration. A released booking ends at
  -- its recorded release. Cancelled bookings without a release are excluded:
  -- the retained schema cannot establish their elapsed allocation reliably.
  eligible as materialized (
    select r.id,coalesce(r.original_room_id,r.room_id) as first_room,r.starts_at,
      least(r.ends_at,coalesce(r.released_at,r.ends_at)) as actual_end
    from public.reservations r
    where (r.status='approved' or r.released_at is not null)
      and r.starts_at<upper_bound and r.ends_at>lower_bound
      and coalesce(r.released_at,r.ends_at)>lower_bound
  ),
  boundaries as (
    select e.id,e.first_room as room_id,e.starts_at as boundary,e.actual_end,0 as priority,
      e.starts_at as ordered_at,null::uuid as move_id
    from eligible e
    union all
    select e.id,x.destination_room_id,greatest(e.starts_at,x.decided_at),e.actual_end,1,
      x.decided_at,x.id
    from eligible e join private.room_relocations x on x.reservation_id=e.id
    where x.status='completed' and x.decided_at<e.actual_end
  ),
  raw_segments as (
    select room_id,boundary as begins,least(actual_end,coalesce(lead(boundary) over
      (partition by id order by boundary,priority,ordered_at,move_id),actual_end)) as finishes
    from boundaries
  ),
  segments as materialized (
    select x.room_id,greatest(x.begins,lower_bound) as begins,least(x.finishes,upper_bound) as finishes
    from raw_segments x join selected_rooms s on s.id=x.room_id
    where x.finishes>x.begins and x.begins<upper_bound and x.finishes>lower_bound
  ),
  daily_allocated as (
    select d.day,coalesce(sum(extract(epoch from least(x.finishes,d.day_end)-greatest(x.begins,d.day_start))) filter(where x.room_id is not null),0) as seconds
    from days d left join segments x on x.begins<d.day_end and x.finishes>d.day_start
    group by d.day
  ),
  activity as (
    select (created_at at time zone 'Asia/Manila')::date as day,
      case when academic_series_id is null then 'requests' else 'classes' end as kind
    from cohort
    union all
    select (e.occurred_at at time zone 'Asia/Manila')::date,
      case e.action when 'flag' then 'flags' when 'clear' then 'clearances' else 'releases' end
    from private.room_action_events e join selected_rooms s on s.id=e.room_id
    where e.action in ('flag','clear','confirm_release') and e.occurred_at>=lower_bound and e.occurred_at<upper_bound
    union all
    select (x.decided_at at time zone 'Asia/Manila')::date,'relocations'
    from private.room_relocations x join selected_rooms s on s.id=x.source_room_id
    where x.status='completed' and x.decided_at>=lower_bound and x.decided_at<upper_bound
  ),
  daily_activity as (
    select d.day,count(*) filter(where a.kind='requests') as requests,count(*) filter(where a.kind='classes') as classes,
      count(*) filter(where a.kind='flags') as flags,count(*) filter(where a.kind='clearances') as clearances,
      count(*) filter(where a.kind='releases') as releases,count(*) filter(where a.kind='relocations') as relocations
    from days d left join activity a on a.day=d.day group by d.day
  ),
  daily as (
    select a.*,round(b.seconds::numeric,3) as allocated_seconds
    from daily_activity a join daily_allocated b on a.day=b.day
  ),
  room_totals as (
    select s.id as room_id,s.code,s.name,s.building_name,s.campus_name,
      round(sum(extract(epoch from x.finishes-x.begins))::numeric,3) as allocated_seconds
    from segments x join selected_rooms s on s.id=x.room_id
    group by s.id,s.code,s.name,s.building_name,s.campus_name
  ),
  conditions as (
    select count(*) filter(where s.active) as active_rooms,
      count(*) filter(where not s.active) as inactive_rooms,
      count(*) filter(where s.active and c.state='restricted') as restricted,
      count(*) filter(where s.active and c.state='vacant' and c.observed_at between stamp-interval '15 minutes' and stamp) as verified_vacant,
      count(*) filter(where s.active and c.state='occupied' and c.observed_at between stamp-interval '15 minutes' and stamp) as verified_occupied,
      count(*) filter(where s.active and (c.state is null or c.state='unknown' or
        (c.state in ('vacant','occupied') and (c.observed_at is null or c.observed_at<stamp-interval '15 minutes' or c.observed_at>stamp)))) as unverified
    from selected_rooms s left join public.room_conditions c on c.room_id=s.id
  )
  select jsonb_build_object(
    'generated_at',stamp,'revision',(select version from public.operations_revision where id=1),
    'start',p_start,'end',p_end,'building_id',p_building_id,
    'daily',(select jsonb_agg(to_jsonb(d) order by d.day) from daily d),
    'totals',(select jsonb_build_object('requests',sum(requests),'classes',sum(classes),'flags',sum(flags),
      'clearances',sum(clearances),'releases',sum(releases),'relocations',sum(relocations),'allocated_seconds',sum(allocated_seconds)) from daily),
    'cohort',(select jsonb_build_object('pending',count(*) filter(where status='pending'),'approved',count(*) filter(where status='approved'),
      'rejected',count(*) filter(where status='rejected'),'cancelled',count(*) filter(where status='cancelled')) from cohort),
    'conditions',(select to_jsonb(c) from conditions c),
    'ranked_room_count',(select count(*) from room_totals),
    'rooms',coalesce((select jsonb_agg(to_jsonb(x) order by x.allocated_seconds desc,x.room_id) from
      (select * from room_totals order by allocated_seconds desc,room_id limit 20) x),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function private.admin_operations_report(date,date,uuid) from public,anon,authenticated,service_role;
grant execute on function private.admin_operations_report(date,date,uuid) to authenticated;
create function public.admin_operations_report(p_start date,p_end date,p_building_id uuid default null)
returns jsonb language sql stable security invoker set search_path=''
as $$ select private.admin_operations_report(p_start,p_end,p_building_id) $$;
revoke all on function public.admin_operations_report(date,date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_operations_report(date,date,uuid) to authenticated;
commit;
