-- Follow-up to the already-recorded live operations migration.
-- Review/CI only: do not deploy from this draft PR.
begin;

create or replace function private.validate_reservation()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    if new.status <> 'pending' or new.starts_at <= clock_timestamp()
       or new.release_requested_at is not null or new.released_at is not null then
      raise exception using errcode='23514', message='INVALID_REQUEST';
    end if;
  else
    if (new.id, new.room_id, new.requester_id, new.request_key, new.starts_at, new.ends_at, new.purpose, new.course, new.created_at)
        is distinct from (old.id, old.room_id, old.requester_id, old.request_key, old.starts_at, old.ends_at, old.purpose, old.course, old.created_at) then
      raise exception using errcode='23514', message='IMMUTABLE_REQUEST';
    end if;
    if new.status <> old.status and not (
      (old.status='pending' and new.status in ('approved','rejected','cancelled'))
      or (old.status='approved' and new.status='cancelled')
    ) then
      raise exception using errcode='23514', message='INVALID_RESERVATION_TRANSITION';
    end if;
    if new.status='approved' and old.status<>'approved' and new.starts_at <= clock_timestamp() then
      raise exception using errcode='23514', message='RESERVATION_ALREADY_STARTED';
    end if;
    -- Even a direct trusted-table update may not free an active approved
    -- interval as an ordinary cancellation. Only the verified Security
    -- release transaction sets released_at and the room observation together.
    if old.status='approved' and new.status='cancelled' and old.starts_at<=clock_timestamp()
      and not coalesce(old.ends_at>clock_timestamp()
        and old.release_requested_at is not null and new.released_at is not null
        and auth.uid() is not null and private.has_verified_totp_session()
        and private.current_app_role()='security',false) then
      raise exception using errcode='23514',message='ACTIVE_RELEASE_REQUIRED';
    end if;
    -- Preserve microsecond precision, including multiple writes in one tx.
    new.updated_at := greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
  end if;
  if (tg_op='INSERT' or (new.status='approved' and old.status<>'approved')) then
    if not exists (
      select 1 from public.rooms r join public.buildings b on b.id=r.building_id
      where r.id=new.room_id and r.active and b.active
    ) then
      raise exception using errcode='23514', message='ROOM_UNAVAILABLE';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.change_room_condition(p_room_id uuid,p_action text,p_version integer,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare actor_role text; cur public.room_conditions%rowtype; new_state text;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or actor_role is null
    or actor_role not in ('security','admin')
  then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_action is null or p_action not in ('vacant','occupied','flag','clear') then
    raise exception using errcode='23514',message='INVALID_ROOM_ACTION';
  end if;
  if not ((actor_role='security' and p_action in ('vacant','occupied','flag')) or (actor_role='admin' and p_action='clear')) then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  perform 1 from public.rooms r join public.buildings b on b.id=r.building_id where r.id=p_room_id and r.active and b.active for update of r;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into cur from public.room_conditions where room_id=p_room_id for update;
  if not found or p_version is distinct from cur.version then raise exception using errcode='40001',message='STALE_ROOM'; end if;
  if cur.state='restricted' and p_action<>'clear' then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  if p_action='clear' and cur.state<>'restricted' then raise exception using errcode='23514',message='NOT_RESTRICTED'; end if;
  if p_action='flag' and (p_reason is null or p_reason not in ('Aircon maintenance','Light replacement','Electrical repair','Projector repair','Furniture repair','Door repair','Water leak','Sanitation','Other safety issue')) then raise exception using errcode='23514',message='INVALID_FLAG_REASON'; end if;
  new_state:=case p_action when 'flag' then 'restricted' when 'clear' then 'unknown' else p_action end;
  update public.room_conditions set state=new_state,observed_at=case when p_action='clear' then null else clock_timestamp() end,
    restriction_reason=case when p_action='flag' then p_reason else null end,version=version+1,updated_at=clock_timestamp()
    where room_id=p_room_id;
  insert into private.room_action_events(room_id,actor_id,action,reason) values(p_room_id,auth.uid(),p_action,case when p_action='flag' then p_reason else null end);
end $$;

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
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='40001',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.starts_at>checked_at or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  update public.reservations set release_requested_at=clock_timestamp() where id=r.id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'propose_release');
end $$;

create or replace function private.confirm_room_release(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer)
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
  if not found or c.version is distinct from p_room_version then raise exception using errcode='40001',message='STALE_ROOM'; end if;
  if c.state='restricted' then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  select * into r from public.reservations where id=link.reservation_id for update;
  if not found or r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='40001',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.release_requested_at is null or r.starts_at>checked_at or r.ends_at<=checked_at then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  -- The officer's explicit confirmation attests that the room is physically vacant.
  -- Cancelling the approved interval removes it from the occupancy projection.
  update public.reservations set status='cancelled',released_at=clock_timestamp() where id=r.id;
  update public.room_conditions set state='vacant',observed_at=clock_timestamp(),restriction_reason=null,version=version+1,updated_at=clock_timestamp() where room_id=r.room_id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'confirm_release');
end $$;

create or replace function public.submit_room_request(p_room_id uuid,p_request_key uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_course text,p_purpose text)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare existing public.reservations%rowtype; result_id uuid;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'') not in ('student','instructor') then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_request_key is null or p_room_id is null or p_starts_at is null or p_ends_at is null
    or p_course is null or p_purpose is null or char_length(btrim(p_course))>120
    or char_length(btrim(p_purpose)) not between 1 and 500
    or not isfinite(p_starts_at) or not isfinite(p_ends_at) or p_ends_at<=p_starts_at then
    raise exception using errcode='23514',message='INVALID_REQUEST';
  end if;
  -- Serialize retries of one request before validation of room/time. A lost
  -- response can be recovered even if the original slot has since started
  -- or become restricted. Hash collisions only serialize unrelated calls.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_request_key::text,0));
  select * into existing from public.reservations where requester_id=auth.uid() and request_key=p_request_key;
  if not found then
    if p_starts_at<=clock_timestamp() then raise exception using errcode='23514',message='INVALID_REQUEST'; end if;
    insert into public.reservations(room_id,request_key,starts_at,ends_at,course,purpose)
    values(p_room_id,p_request_key,p_starts_at,p_ends_at,btrim(p_course),btrim(p_purpose))
    on conflict(requester_id,request_key) do nothing returning id into result_id;
    if result_id is not null then return result_id; end if;
    select * into existing from public.reservations where requester_id=auth.uid() and request_key=p_request_key;
  end if;
  if existing.id is null or (existing.room_id,existing.starts_at,existing.ends_at,existing.course,existing.purpose)
    is distinct from (p_room_id,p_starts_at,p_ends_at,btrim(p_course),btrim(p_purpose)) then
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  return existing.id;
end $$;

-- Remove the unversioned browser update path. Preserve read isolation and
-- constrained submission grants. All browser status decisions now use the
-- authorized compare-and-set RPC below.
revoke update (status) on public.reservations from authenticated;
drop policy reservations_authorized_update on public.reservations;

create function private.set_reservation_status(p_reservation_id uuid,p_status text,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security definer set search_path=''
as $$
declare actor_role text; target_room uuid; r public.reservations%rowtype; checked_at timestamptz; result_stamp timestamptz;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(actor_role,'') not in ('student','instructor','admin') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  if p_status is null or p_status not in ('approved','rejected','cancelled') then
    raise exception using errcode='23514',message='INVALID_RESERVATION_ACTION';
  end if;
  if actor_role<>'admin' and p_status<>'cancelled' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  -- Read only an authorized target before acquiring locks. Consistent
  -- ordering with release/condition RPCs prevents lock-order inversion.
  select room_id into target_room from public.reservations where id=p_reservation_id
    and (actor_role='admin' or requester_id=auth.uid());
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms where id=target_room for update;
  select * into r from public.reservations where id=p_reservation_id
    and (actor_role='admin' or requester_id=auth.uid()) for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_expected_updated_at is distinct from r.updated_at then
    raise exception using errcode='40001',message='STALE_RESERVATION';
  end if;
  checked_at:=clock_timestamp();
  if r.status='approved' and p_status='cancelled' and r.starts_at<=checked_at then
    raise exception using errcode='23514',message='ACTIVE_RELEASE_REQUIRED';
  end if;
  if actor_role<>'admin' and r.starts_at<=checked_at then
    raise exception using errcode='23514',message='RESERVATION_ALREADY_STARTED';
  end if;
  if not ((r.status='pending' and p_status in ('approved','rejected','cancelled'))
      or (r.status='approved' and p_status='cancelled')) then
    raise exception using errcode='23514',message='INVALID_RESERVATION_TRANSITION';
  end if;
  update public.reservations set status=p_status where id=r.id returning updated_at into result_stamp;
  return result_stamp;
exception when exclusion_violation then
  -- Do not return exclusion-constraint details (another booking's interval).
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;
revoke all on function private.set_reservation_status(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function private.set_reservation_status(uuid,text,timestamptz) to authenticated;
create function public.set_reservation_status(p_reservation_id uuid,p_status text,p_expected_updated_at timestamptz)
returns timestamptz language sql security invoker set search_path=''
as $$ select private.set_reservation_status(p_reservation_id,p_status,p_expected_updated_at) $$;
revoke all on function public.set_reservation_status(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.set_reservation_status(uuid,text,timestamptz) to authenticated;

-- Support the existing snapshot filters without changing its privacy contract.
create index reservations_snapshot_end_idx on public.reservations(ends_at,starts_at);
create index reservations_owner_snapshot_end_idx on public.reservations(requester_id,ends_at,starts_at);
create index room_work_queue_snapshot_end_idx on public.room_work_queue(ends_at,starts_at);
create index room_busy_slots_snapshot_end_idx on public.room_busy_slots(ends_at,starts_at);
commit;
