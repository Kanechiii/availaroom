-- Scheduled class occurrences share the existing reservation ledger.
-- No university timetable, identities or live data are seeded.
begin;
alter table public.reservations
  add column academic_series_id uuid,
  add column academic_occurrence_no smallint,
  add column academic_section text,
  add column academic_confirmed_at timestamptz,
  add constraint academic_occurrence_shape check (
    (academic_series_id is null and academic_occurrence_no is null and academic_section is null and academic_confirmed_at is null)
    or (academic_series_id is not null and academic_occurrence_no is not null and academic_occurrence_no between 1 and 16
      and academic_section is not null and char_length(btrim(academic_section)) between 1 and 80
      and char_length(btrim(course)) between 1 and 120
      and (academic_confirmed_at is null or (academic_confirmed_at>=starts_at and academic_confirmed_at<ends_at)))
  ),
  add constraint academic_series_occurrence_unique unique(academic_series_id,academic_occurrence_no),
  add constraint academic_no_instructor_overlap exclude using gist
    (requester_id extensions.gist_uuid_ops with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (status='approved' and academic_series_id is not null);

-- The API has no grants to insert or update academic metadata directly.
-- Preserve immutable series identifiers and section even for trusted writes.
create function private.guard_academic_metadata() returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  if (new.academic_series_id,new.academic_occurrence_no,new.academic_section)
      is distinct from (old.academic_series_id,old.academic_occurrence_no,old.academic_section)
    or (old.academic_confirmed_at is not null and new.academic_confirmed_at is distinct from old.academic_confirmed_at) then
    raise exception using errcode='23514',message='IMMUTABLE_REQUEST';
  end if;
  return new;
end $$;
revoke all on function private.guard_academic_metadata() from public,anon,authenticated,service_role;
create trigger reservation_academic_metadata before update on public.reservations
  for each row execute function private.guard_academic_metadata();

-- Only verified admins need account identity to assign a class. Ordinary
-- members and Security receive no roster or academic metadata of other users.
create function private.academic_instructor_roster() returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
  perform private.require_inventory_admin();
  select coalesce(jsonb_agg(to_jsonb(r) order by r.display_name,r.email,r.id),'[]'::jsonb) into result
  from (
    select m.user_id as id,coalesce(nullif(btrim(p.display_name),''),'Instructor') as display_name,coalesce(u.email,'') as email
    from public.memberships m join auth.users u on u.id=m.user_id
    left join public.profiles p on p.id=m.user_id
    where m.role='instructor' and m.status='active'
  ) r;
  return result;
end $$;
revoke all on function private.academic_instructor_roster() from public,anon,authenticated,service_role;
grant execute on function private.academic_instructor_roster() to authenticated;

-- A caller-provided series UUID is the idempotency key. Every occurrence
-- uses the same standard pending->approved path inside one transaction.
-- No artificial status or booking projection is written by this API.
create function private.publish_academic_series(p_series_id uuid,p_instructor_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_course text,p_section text,p_weeks integer)
returns uuid language plpgsql security definer set search_path=''
as $$
declare i integer; r_id uuid; existing_count integer; matching_count integer; violated text;
begin
  perform private.require_inventory_admin();
  if p_series_id is null or p_instructor_id is null or p_room_id is null
    or p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
    or p_ends_at<=p_starts_at or p_ends_at-p_starts_at>interval '24 hours'
    or p_course is null or char_length(btrim(p_course)) not between 1 and 120
    or p_section is null or char_length(btrim(p_section)) not between 1 and 80
    or p_weeks is null or p_weeks not between 1 and 16 then
    raise exception using errcode='23514',message='INVALID_ACADEMIC_SCHEDULE';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_series_id::text,0));
  select count(*),count(*) filter(where requester_id=p_instructor_id and room_id=p_room_id
    and course=btrim(p_course) and academic_section=btrim(p_section)
    and academic_occurrence_no<=p_weeks
    and starts_at=p_starts_at+(academic_occurrence_no-1)*interval '168 hours'
    and ends_at=p_ends_at+(academic_occurrence_no-1)*interval '168 hours')
    into existing_count,matching_count from public.reservations where academic_series_id=p_series_id;
  if existing_count>0 then
    if existing_count=p_weeks and matching_count=p_weeks then return p_series_id; end if;
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  if p_starts_at<=clock_timestamp() or p_ends_at+(p_weeks-1)*interval '168 hours'>clock_timestamp()+interval '365 days' then
    raise exception using errcode='23514',message='INVALID_ACADEMIC_SCHEDULE';
  end if;
  -- Lock the actual membership while assigning; never trust editable JWT metadata.
  perform 1 from public.memberships where user_id=p_instructor_id and role='instructor' and status='active' for share;
  if not found then raise exception using errcode='23514',message='INSTRUCTOR_UNAVAILABLE'; end if;
  perform 1 from public.rooms r join public.buildings b on b.id=r.building_id
    where r.id=p_room_id and r.active and b.active for update of r;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  for i in 1..p_weeks loop
    insert into public.reservations(room_id,requester_id,starts_at,ends_at,course,purpose,academic_series_id,academic_occurrence_no,academic_section)
      values(p_room_id,p_instructor_id,p_starts_at+(i-1)*interval '168 hours',p_ends_at+(i-1)*interval '168 hours',
        btrim(p_course),'Scheduled academic class',p_series_id,i,btrim(p_section)) returning id into r_id;
    update public.reservations set status='approved' where id=r_id;
  end loop;
  return p_series_id;
exception when exclusion_violation then
  get stacked diagnostics violated=constraint_name;
  if violated='academic_no_instructor_overlap' then
    raise exception using errcode='23P01',message='INSTRUCTOR_SCHEDULE_CONFLICT';
  end if;
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;
revoke all on function private.publish_academic_series(uuid,uuid,uuid,timestamptz,timestamptz,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function private.publish_academic_series(uuid,uuid,uuid,timestamptz,timestamptz,text,text,integer) to authenticated;
create function public.publish_academic_series(p_series_id uuid,p_instructor_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_course text,p_section text,p_weeks integer)
returns uuid language sql security invoker set search_path=''
as $$ select private.publish_academic_series(p_series_id,p_instructor_id,p_room_id,p_starts_at,p_ends_at,p_course,p_section,p_weeks) $$;
revoke all on function public.publish_academic_series(uuid,uuid,uuid,timestamptz,timestamptz,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.publish_academic_series(uuid,uuid,uuid,timestamptz,timestamptz,text,text,integer) to authenticated;

-- Instructor confirmation is not a room observation. It neither marks a
-- room occupied nor releases a booking; existing Security actions remain
-- authoritative for physical state. All other lifecycle operations are reused.
create function private.confirm_academic_session(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security definer set search_path=''
as $$
declare target_room uuid; r public.reservations%rowtype; checked_at timestamptz; result_stamp timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'instructor' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select room_id into target_room from public.reservations where id=p_reservation_id and requester_id=auth.uid() and academic_series_id is not null;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms a join public.buildings b on b.id=a.building_id where a.id=target_room and a.active and b.active for update of a;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into r from public.reservations where id=p_reservation_id and requester_id=auth.uid() for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='40001',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.starts_at>checked_at or r.ends_at<=checked_at or r.release_requested_at is not null
    or r.academic_confirmed_at is not null then raise exception using errcode='23514',message='ACADEMIC_SESSION_NOT_ELIGIBLE'; end if;
  if not exists(select 1 from public.room_conditions where room_id=target_room and state<>'restricted') then
    raise exception using errcode='23514',message='ROOM_RESTRICTED';
  end if;
  update public.reservations set academic_confirmed_at=checked_at where id=r.id returning updated_at into result_stamp;
  return result_stamp;
end $$;
revoke all on function private.confirm_academic_session(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function private.confirm_academic_session(uuid,timestamptz) to authenticated;
create function public.confirm_academic_session(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns timestamptz language sql security invoker set search_path=''
as $$ select private.confirm_academic_session(p_reservation_id,p_expected_updated_at) $$;
revoke all on function public.confirm_academic_session(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.confirm_academic_session(uuid,timestamptz) to authenticated;

create or replace function public.operations_snapshot() returns jsonb language plpgsql stable security invoker set search_path=''
as $$
begin
  if auth.uid() is null or not private.has_verified_totp_session() or private.current_app_role() is null then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  return jsonb_build_object(
    'server_time',statement_timestamp(),
    'revision',(select version from public.operations_revision where id=1),
    'buildings',coalesce((select jsonb_agg(to_jsonb(b) order by b.name) from public.buildings b),'[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(to_jsonb(r) order by r.code) from public.rooms r),'[]'::jsonb),
    'conditions',coalesce((select jsonb_agg(to_jsonb(c)) from public.room_conditions c),'[]'::jsonb),
    'reservations',coalesce((select jsonb_agg(to_jsonb(r) order by r.starts_at desc) from (
      select id,room_id,starts_at,ends_at,course,purpose,status,updated_at,release_requested_at,released_at,
        academic_series_id,academic_occurrence_no,academic_section,academic_confirmed_at,
        case when academic_series_id is not null then requester_id else null end as academic_instructor_id
      from public.reservations where ends_at>=statement_timestamp()-interval '30 days') r),'[]'::jsonb),
    'busy',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from (
      select room_id,starts_at,ends_at from public.room_busy_slots where ends_at>statement_timestamp()) s),'[]'::jsonb),
    'academic_instructors',case when private.current_app_role()='admin' then private.academic_instructor_roster() else '[]'::jsonb end,
    'inventory_history',case when private.current_app_role()='admin' then private.admin_inventory_history() else '[]'::jsonb end,
    'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb)
  );
end $$;
commit;
