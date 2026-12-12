-- Keep the original operations_snapshot contract for older clients.
begin;
set local lock_timeout='5s';
alter table public.reservations add column acknowledged_at timestamptz
  check(acknowledged_at is null or (academic_confirmed_at is not null
    and acknowledged_at>=academic_confirmed_at and acknowledged_at<ends_at));

create or replace function private.propose_room_release(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.reservations%rowtype; target_room uuid; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'') not in ('student','instructor') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  -- Match the room -> reservation lock order used by status decisions and confirmation.
  select room_id into target_room from public.reservations where id=p_reservation_id and requester_id=auth.uid();
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms where id=target_room for update;
  select * into r from public.reservations where id=p_reservation_id and requester_id=auth.uid() for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='PT409',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if (r.academic_series_id is not null and r.acknowledged_at is null) or r.status<>'approved' or r.starts_at>checked_at or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  update public.reservations set release_requested_at=clock_timestamp() where id=r.id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'propose_release');
end $$;
create or replace function private.acknowledge_class(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer)
returns void language plpgsql security definer set search_path=''
as $$
declare link public.room_work_queue%rowtype; r public.reservations%rowtype; c public.room_conditions%rowtype; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select * into link from public.room_work_queue where id=p_task_id;
  if not found then raise exception using errcode='23514',message='TASK_UNAVAILABLE'; end if;
  perform 1 from public.rooms r1 join public.buildings b on b.id=r1.building_id where r1.id=link.room_id and r1.active and b.active for update of r1;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into c from public.room_conditions where room_id=link.room_id for update;
  if not found or c.version is distinct from p_room_version then raise exception using errcode='PT409',message='STALE_ROOM'; end if;
  if c.state='restricted' then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  select * into r from public.reservations where id=link.reservation_id for update;
  if not found or r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='PT409',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.room_id<>link.room_id or r.status<>'approved' or r.academic_confirmed_at is null
    or r.acknowledged_at is not null or r.release_requested_at is not null
    or r.starts_at>checked_at or r.ends_at<=checked_at then
    raise exception using errcode='23514',message='ACADEMIC_SESSION_NOT_ELIGIBLE';
  end if;
  perform private.change_room_condition(r.room_id,'occupied',p_room_version,null);
  update public.reservations set acknowledged_at=checked_at where id=r.id;
end $$;

create function private.review_room_request(p_task_id uuid,p_status text,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare link public.room_work_queue%rowtype; r public.reservations%rowtype; result_stamp timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  if p_status is null or p_status not in ('approved','rejected') then
    raise exception using errcode='23514',message='INVALID_RESERVATION_ACTION';
  end if;
  select * into link from public.room_work_queue where id=p_task_id;
  if not found then raise exception using errcode='23514',message='TASK_UNAVAILABLE'; end if;
  perform 1 from public.rooms where id=link.room_id for update;
  select * into r from public.reservations where id=link.reservation_id for update;
  if not found or r.room_id<>link.room_id or r.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode='PT409',message='STALE_RESERVATION';
  end if;
  if r.requester_id=auth.uid() or r.status<>'pending' or r.academic_series_id is not null or r.starts_at<=clock_timestamp() then
    raise exception using errcode='23514',message='INVALID_RESERVATION_TRANSITION';
  end if;
  update public.reservations set status=p_status where id=r.id returning updated_at into result_stamp;
  return result_stamp;
exception when exclusion_violation then
  -- Do not return exclusion-constraint details (another booking's interval).
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;

-- Only actionable requests expose course and purpose. No account or reservation IDs.
create function private.security_review_tasks() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.starts_at,t.id) from (
    select q.id,q.room_id,q.starts_at,q.ends_at,q.status,q.updated_at,q.released_at,q.release_requested_at,
      case when q.status='pending' then 'review' when q.release_requested_at is not null then 'release' else 'acknowledge' end as workflow,
      case when q.status='pending' then r.course else '' end as course,
      case when q.status='pending' then r.purpose when q.release_requested_at is not null then 'Release requested' else 'Class session' end as purpose,
      case when m.role in ('student','instructor') then m.role end as requester
    from public.room_work_queue q join public.reservations r on r.id=q.reservation_id
    left join public.memberships m on m.user_id=r.requester_id
    where (q.status='pending' and r.academic_series_id is null and q.starts_at>statement_timestamp() and r.requester_id<>auth.uid())
       or (q.status='approved' and q.starts_at<=statement_timestamp() and q.ends_at>statement_timestamp()
           and (q.release_requested_at is not null or (r.academic_confirmed_at is not null and r.acknowledged_at is null)))
  ) t),'[]'::jsonb);
end $$;

create or replace function private.notify_reservation_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text; detail text; category text:='reservation'; staff text:='admin';
begin
  if tg_op='INSERT' then
    if new.academic_series_id is not null then return new; end if;
    label:='Reservation requested';detail:='A room request was submitted for review.';staff:='staff';
  elsif new.status is distinct from old.status then
    if new.released_at is not null then
      label:='Room released'; detail:='Security confirmed release of the reserved interval.'; category:='release';staff:='staff';
    elsif new.status='approved' then
      if new.academic_series_id is not null then
        label:='Class scheduled';detail:='An academic class occurrence was published.';category:='academic';
      else label:='Reservation approved';detail:='A room reservation was approved.';end if;
      staff:='staff';
    elsif new.status='rejected' then label:='Reservation rejected';detail:='A pending request was rejected.';
    elsif new.status='cancelled' then label:='Reservation cancelled';detail:='A booking or request was cancelled.';
      if old.status='approved' then staff:='staff'; end if;
    else return new; end if;
  elsif new.release_requested_at is distinct from old.release_requested_at and new.release_requested_at is not null then
    label:='Release proposed';detail:='Early release needs physical vacancy verification by Security.';category:='release';staff:='staff';
  elsif new.academic_confirmed_at is distinct from old.academic_confirmed_at and new.academic_confirmed_at is not null then
    label:='Class session confirmed';detail:='An instructor confirmed the current class session. Security must verify occupancy.';category:='academic';staff:='staff';
  elsif new.acknowledged_at is distinct from old.acknowledged_at and new.acknowledged_at is not null then
    insert into private.notifications(kind,audience,owner_id,reservation_id,room_id,title,body)
      values('academic','owner',new.requester_id,new.id,new.room_id,'Session acknowledged','Security verified occupancy. You can now propose early release.');
    return new;
  else return new; end if;
  insert into private.notifications(kind,audience,owner_id,reservation_id,room_id,title,body)
    values(category,'owner',new.requester_id,new.id,new.room_id,label,detail),
          (category,staff,null,new.id,new.room_id,label,detail);
  return new;
end $$;
create or replace function public.dashboard_snapshot() returns jsonb language plpgsql stable security invoker set search_path=''
as $$
begin
  if auth.uid() is null or not private.has_verified_totp_session() or private.current_app_role() is null then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  return jsonb_build_object(
    'reviewQueue',true,
    'server_time',statement_timestamp(),
    'revision',(select version from public.operations_revision where id=1),
    'buildings',coalesce((select jsonb_agg(to_jsonb(b) order by b.name) from public.buildings b),'[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(to_jsonb(r) order by r.code) from public.rooms r),'[]'::jsonb),
    'conditions',coalesce((select jsonb_agg(to_jsonb(c)) from public.room_conditions c),'[]'::jsonb),
    'reservations',coalesce((select jsonb_agg(to_jsonb(r) order by r.starts_at desc) from (
      select id,room_id,starts_at,ends_at,course,purpose,status,updated_at,release_requested_at,released_at,
        original_room_id,room_assigned_from,academic_series_id,academic_occurrence_no,academic_section,academic_confirmed_at,acknowledged_at,
        case when academic_series_id is not null then requester_id else null end as academic_instructor_id
      from public.reservations where ends_at>=statement_timestamp()-interval '30 days') r),'[]'::jsonb),
    'busy',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from (
      select room_id,starts_at,ends_at from public.room_busy_slots where ends_at>statement_timestamp()) s),'[]'::jsonb),
    'relocations',private.relocation_snapshot(),
    'notifications',private.notification_snapshot(),
    'announcements',case when private.current_app_role()='admin' then private.announcement_snapshot() else '[]'::jsonb end,
    'academic_instructors',case when private.current_app_role()='admin' then private.academic_instructor_roster() else '[]'::jsonb end,
    'inventory_history',case when private.current_app_role()='admin' then private.admin_inventory_history() else '[]'::jsonb end,
    'tasks',case when private.current_app_role()='security' then private.security_review_tasks() else coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb) end
  );
end $$;
revoke all on function public.dashboard_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.dashboard_snapshot() to authenticated;
revoke all on function private.security_review_tasks() from public,anon,authenticated,service_role;
grant execute on function private.security_review_tasks() to authenticated;

create function public.review_room_request(p_task_id uuid,p_status text,p_expected_updated_at timestamptz) returns timestamptz
language sql security invoker set search_path='' as $$ select private.review_room_request(p_task_id,p_status,p_expected_updated_at); $$;
revoke all on function private.review_room_request(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function private.review_room_request(uuid,text,timestamptz) to authenticated;
revoke all on function public.review_room_request(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.review_room_request(uuid,text,timestamptz) to authenticated;

create function public.acknowledge_class(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer) returns void
language sql security invoker set search_path='' as $$ select private.acknowledge_class(p_task_id,p_expected_updated_at,p_room_version); $$;
revoke all on function private.acknowledge_class(uuid,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function private.acknowledge_class(uuid,timestamptz,integer) to authenticated;
revoke all on function public.acknowledge_class(uuid,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function public.acknowledge_class(uuid,timestamptz,integer) to authenticated;
notify pgrst,'reload schema';
commit;
