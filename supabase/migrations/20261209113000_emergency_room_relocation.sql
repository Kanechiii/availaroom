-- Emergency relocation: propose then confirm, with immutable booking identity.
-- Review/CI only; no live migration application or campus data seeding.
begin;
alter table public.reservations
  add column original_room_id uuid references public.rooms(id) on delete restrict,
  add column room_assigned_from timestamptz,
  add constraint reservation_relocation_shape check (
    (original_room_id is null and room_assigned_from is null)
    or (original_room_id is not null and room_assigned_from is not null
      and isfinite(room_assigned_from) and room_assigned_from>=starts_at and room_assigned_from<ends_at)
  );
create index reservations_original_room_idx on public.reservations(original_room_id);
-- An active reassignment starts at confirmation, not the original class start.
-- Full original interval is retained for academic instructor overlap.
alter table public.reservations drop constraint reservation_no_approved_overlap;
alter table public.reservations add constraint reservation_no_approved_overlap exclude using gist
  (room_id extensions.gist_uuid_ops with =,tstzrange(coalesce(room_assigned_from,starts_at),ends_at,'[)') with &&)
  where (status='approved');

create table private.room_relocations (
  id uuid primary key,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  reservation_version timestamptz not null,
  source_room_id uuid not null references public.rooms(id) on delete restrict,
  destination_room_id uuid not null references public.rooms(id) on delete restrict,
  source_inventory_version integer not null,
  destination_inventory_version integer not null,
  restriction_reason text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  proposed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check(status in ('pending','completed','withdrawn')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  check(source_room_id<>destination_room_id),
  check((status='pending' and decided_at is null and decided_by is null) or (status<>'pending' and decided_at is not null))
);
alter table private.room_relocations enable row level security;
revoke all on private.room_relocations from public,anon,authenticated,service_role;
create unique index room_relocations_one_pending_idx on private.room_relocations(reservation_id) where status='pending';
create index room_relocations_reservation_idx on private.room_relocations(reservation_id,created_at desc);
create index room_relocations_source_idx on private.room_relocations(source_room_id);
create index room_relocations_destination_idx on private.room_relocations(destination_room_id);
create index room_relocations_proposed_by_idx on private.room_relocations(proposed_by);
create index room_relocations_decided_by_idx on private.room_relocations(decided_by);
create trigger relocations_revision after insert or update or delete on private.room_relocations
  for each statement execute function private.bump_operations_revision();

-- Internal helpers run under the narrowly authorized RPC's transaction.
-- Sort both room locks before touching either booking or condition record.
create function private.lock_relocation_rooms(p_source uuid,p_destination uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if p_source is null or p_destination is null or p_source=p_destination then
    raise exception using errcode='23514',message='INVALID_RELOCATION';
  end if;
  perform 1 from public.rooms where id in (p_source,p_destination) order by id for update;
  get diagnostics n=row_count;
  if n<>2 then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
end $$;
revoke all on function private.lock_relocation_rooms(uuid,uuid) from public,anon,authenticated,service_role;

create function private.check_relocation_destination(p_source uuid,p_destination uuid,p_from timestamptz,p_until timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.rooms s join public.buildings sb on sb.id=s.building_id
    join public.rooms d on d.id=p_destination join public.buildings db on db.id=d.building_id
    where s.id=p_source and s.active and sb.active and d.active and db.active
      and lower(btrim(sb.campus_name))=lower(btrim(db.campus_name))
      and (s.capacity is null or (d.capacity is not null and d.capacity>=s.capacity))) then
    raise exception using errcode='23514',message='RELOCATION_DESTINATION_UNSUITABLE';
  end if;
  if not exists(select 1 from public.room_conditions where room_id=p_source and state='restricted') then
    raise exception using errcode='23514',message='RELOCATION_SOURCE_NOT_RESTRICTED';
  end if;
  if not exists(select 1 from public.room_conditions where room_id=p_destination and state<>'restricted') then
    raise exception using errcode='23514',message='ROOM_RESTRICTED';
  end if;
  if p_from>=p_until then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  if exists(select 1 from public.room_busy_slots where room_id=p_destination and starts_at<p_until and ends_at>p_from) then
    raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
  end if;
end $$;
revoke all on function private.check_relocation_destination(uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated,service_role;

create or replace function private.validate_reservation()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    if new.status <> 'pending' or new.starts_at <= clock_timestamp()
       or new.release_requested_at is not null or new.released_at is not null
       or new.original_room_id is not null or new.room_assigned_from is not null then
      raise exception using errcode='23514', message='INVALID_REQUEST';
    end if;
  else
    if (new.id, new.requester_id, new.request_key, new.starts_at, new.ends_at, new.purpose, new.course, new.created_at)
        is distinct from (old.id, old.requester_id, old.request_key, old.starts_at, old.ends_at, old.purpose, old.course, old.created_at) then
      raise exception using errcode='23514', message='IMMUTABLE_REQUEST';
    end if;
    -- Only a verified Security completion in this transaction can move an
    -- approved reservation. Original request identity and interval stay fixed.
    if (new.room_id,new.original_room_id,new.room_assigned_from)
        is distinct from (old.room_id,old.original_room_id,old.room_assigned_from) then
      if not coalesce(auth.uid() is not null and private.has_verified_totp_session()
          and private.current_app_role()='security' and old.status='approved' and new.status='approved'
          and old.release_requested_at is null and new.release_requested_at is null
          and old.room_id<>new.room_id and new.original_room_id=coalesce(old.original_room_id,old.room_id)
          and exists(select 1 from private.room_relocations x
            where x.reservation_id=old.id and x.reservation_version=old.updated_at and x.status='completed'
              and x.source_room_id=old.room_id and x.destination_room_id=new.room_id
              and x.decided_by=auth.uid() and new.room_assigned_from=greatest(old.starts_at,x.decided_at)),false) then
        raise exception using errcode='23514',message='IMMUTABLE_REQUEST';
      end if;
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
  if (tg_op='INSERT' or (new.status='approved' and (old.status<>'approved' or new.room_id<>old.room_id))) then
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

create or replace function private.guard_reservation_room() returns trigger language plpgsql security definer set search_path=''
as $$
declare blocked boolean;
begin
  if tg_op='INSERT' or (new.status='approved' and (old.status<>'approved' or new.room_id<>old.room_id)) then
    perform 1 from public.rooms where id=new.room_id and active for update;
    if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
    select state='restricted' into blocked from public.room_conditions where room_id=new.room_id;
    if blocked then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  end if;
  return new;
end $$;

create or replace function private.sync_reservation_state()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op='UPDATE' and new.status=old.status then
    if new.status='approved' and (new.room_id,new.room_assigned_from) is distinct from (old.room_id,old.room_assigned_from) then
      update public.room_busy_slots set room_id=new.room_id,starts_at=coalesce(new.room_assigned_from,new.starts_at),ends_at=new.ends_at
        where reservation_id=new.id;
    end if;
    return new;
  end if;
  if new.status='approved' then
    insert into public.room_busy_slots(reservation_id,room_id,starts_at,ends_at)
    values (new.id,new.room_id,coalesce(new.room_assigned_from,new.starts_at),new.ends_at);
  elsif tg_op='UPDATE' and old.status='approved' then
    delete from public.room_busy_slots where reservation_id=new.id;
  end if;
  insert into private.reservation_events(reservation_id,actor_id,previous_status,new_status)
  values(new.id,auth.uid(),case when tg_op='UPDATE' then old.status else null end,new.status);
  return new;
end;
$$;

create or replace function private.sync_room_work_queue() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.room_work_queue(reservation_id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at)
  values(new.id,new.room_id,new.starts_at,new.ends_at,new.status,new.release_requested_at,new.released_at,new.updated_at)
  on conflict(reservation_id) do update set room_id=excluded.room_id,status=excluded.status,release_requested_at=excluded.release_requested_at,released_at=excluded.released_at,updated_at=excluded.updated_at;
  return new;
end $$;

-- Preserve request/series idempotency after a legitimate room change.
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
  if existing.id is null or (coalesce(existing.original_room_id,existing.room_id),existing.starts_at,existing.ends_at,existing.course,existing.purpose)
    is distinct from (p_room_id,p_starts_at,p_ends_at,btrim(p_course),btrim(p_purpose)) then
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  return existing.id;
end $$;

create or replace function private.publish_academic_series(p_series_id uuid,p_instructor_id uuid,p_room_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_course text,p_section text,p_weeks integer)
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
  select count(*),count(*) filter(where requester_id=p_instructor_id and coalesce(original_room_id,room_id)=p_room_id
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

create function private.propose_room_relocation(p_proposal_id uuid,p_reservation_id uuid,p_expected_updated_at timestamptz,p_destination_room_id uuid,p_verified boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.reservations%rowtype; existing private.room_relocations%rowtype; source_id uuid; checked_at timestamptz;
begin
  perform private.require_inventory_admin();
  if p_proposal_id is null or not coalesce(p_verified,false) then raise exception using errcode='23514',message='INVALID_RELOCATION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('relocation:'||p_proposal_id::text,0));
  select * into existing from private.room_relocations where id=p_proposal_id;
  if found then
    if (existing.reservation_id,existing.reservation_version,existing.destination_room_id)
      is not distinct from (p_reservation_id,p_expected_updated_at,p_destination_room_id) then return existing.id; end if;
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  select room_id into source_id from public.reservations where id=p_reservation_id;
  if not found then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  perform private.lock_relocation_rooms(source_id,p_destination_room_id);
  select * into r from public.reservations where id=p_reservation_id for update;
  if not found or r.room_id is distinct from source_id or r.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode='40001',message='STALE_RESERVATION';
  end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE';
  end if;
  if exists(select 1 from private.room_relocations where reservation_id=r.id and status='pending') then
    raise exception using errcode='23514',message='RELOCATION_ALREADY_PENDING';
  end if;
  perform private.check_relocation_destination(source_id,p_destination_room_id,greatest(r.starts_at,checked_at),r.ends_at);
  insert into private.room_relocations(id,reservation_id,reservation_version,source_room_id,destination_room_id,source_inventory_version,destination_inventory_version,restriction_reason,starts_at,ends_at,proposed_by)
    select p_proposal_id,r.id,r.updated_at,source_id,p_destination_room_id,s.inventory_version,d.inventory_version,c.restriction_reason,r.starts_at,r.ends_at,auth.uid()
    from public.rooms s join public.room_conditions c on c.room_id=s.id cross join public.rooms d
    where s.id=source_id and d.id=p_destination_room_id;
  return p_proposal_id;
end $$;
revoke all on function private.propose_room_relocation(uuid,uuid,timestamptz,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.propose_room_relocation(uuid,uuid,timestamptz,uuid,boolean) to authenticated;
create function public.propose_room_relocation(p_proposal_id uuid,p_reservation_id uuid,p_expected_updated_at timestamptz,p_destination_room_id uuid,p_verified boolean)
returns uuid language sql security invoker set search_path=''
as $$ select private.propose_room_relocation(p_proposal_id,p_reservation_id,p_expected_updated_at,p_destination_room_id,p_verified) $$;
revoke all on function public.propose_room_relocation(uuid,uuid,timestamptz,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.propose_room_relocation(uuid,uuid,timestamptz,uuid,boolean) to authenticated;

create function private.confirm_room_relocation(p_proposal_id uuid,p_source_version integer,p_destination_version integer,p_attested boolean,p_active_source_cleared boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare x private.room_relocations%rowtype; r public.reservations%rowtype; s public.room_conditions%rowtype; d public.room_conditions%rowtype; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  if not coalesce(p_attested,false) then raise exception using errcode='23514',message='INVALID_RELOCATION'; end if;
  select * into x from private.room_relocations where id=p_proposal_id;
  if not found then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  perform private.lock_relocation_rooms(x.source_room_id,x.destination_room_id);
  select * into x from private.room_relocations where id=p_proposal_id for update;
  if not found or x.status<>'pending' then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  select * into r from public.reservations where id=x.reservation_id for update;
  if not found or r.room_id is distinct from x.source_room_id or r.updated_at is distinct from x.reservation_version then
    raise exception using errcode='40001',message='STALE_RESERVATION';
  end if;
  if not exists(select 1 from public.rooms where id=x.source_room_id and inventory_version=x.source_inventory_version)
    or not exists(select 1 from public.rooms where id=x.destination_room_id and inventory_version=x.destination_inventory_version) then
    raise exception using errcode='40001',message='STALE_INVENTORY';
  end if;
  select * into s from public.room_conditions where room_id=x.source_room_id for update;
  select * into d from public.room_conditions where room_id=x.destination_room_id for update;
  if s.version is distinct from p_source_version or d.version is distinct from p_destination_version then
    raise exception using errcode='40001',message='STALE_ROOM';
  end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE';
  end if;
  if s.restriction_reason is distinct from x.restriction_reason then raise exception using errcode='40001',message='STALE_ROOM'; end if;
  perform private.check_relocation_destination(x.source_room_id,x.destination_room_id,greatest(r.starts_at,checked_at),r.ends_at);
  if r.starts_at<=checked_at and (not coalesce(p_active_source_cleared,false) or d.state<>'vacant'
      or d.observed_at is null or d.observed_at<checked_at-interval '15 minutes' or d.observed_at>checked_at) then
    raise exception using errcode='23514',message='RELOCATION_ACTIVE_VERIFICATION_REQUIRED';
  end if;
  -- Completion and reassignment are one transaction. If any trigger or
  -- exclusion check fails, the proposal remains pending and no slot moves.
  update private.room_relocations set status='completed',decided_by=auth.uid(),decided_at=checked_at where id=x.id;
  update public.reservations set room_id=x.destination_room_id,original_room_id=coalesce(r.original_room_id,r.room_id),
    room_assigned_from=greatest(r.starts_at,checked_at) where id=r.id;
  -- Source stays restricted. Do not claim physical occupancy in destination.
  return x.id;
exception when exclusion_violation then
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;
revoke all on function private.confirm_room_relocation(uuid,integer,integer,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function private.confirm_room_relocation(uuid,integer,integer,boolean,boolean) to authenticated;
create function public.confirm_room_relocation(p_proposal_id uuid,p_source_version integer,p_destination_version integer,p_attested boolean,p_active_source_cleared boolean)
returns uuid language sql security invoker set search_path=''
as $$ select private.confirm_room_relocation(p_proposal_id,p_source_version,p_destination_version,p_attested,p_active_source_cleared) $$;
revoke all on function public.confirm_room_relocation(uuid,integer,integer,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.confirm_room_relocation(uuid,integer,integer,boolean,boolean) to authenticated;

create function private.withdraw_room_relocation(p_proposal_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform private.require_inventory_admin();
  update private.room_relocations set status='withdrawn',decided_by=auth.uid(),decided_at=clock_timestamp()
    where id=p_proposal_id and status='pending' returning id into result;
  if not found then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  return result;
end $$;
revoke all on function private.withdraw_room_relocation(uuid) from public,anon,authenticated,service_role;
grant execute on function private.withdraw_room_relocation(uuid) to authenticated;
create function public.withdraw_room_relocation(p_proposal_id uuid)
returns uuid language sql security invoker set search_path=''
as $$ select private.withdraw_room_relocation(p_proposal_id) $$;
revoke all on function public.withdraw_room_relocation(uuid) from public,anon,authenticated,service_role;
grant execute on function public.withdraw_room_relocation(uuid) to authenticated;

create function private.relocation_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_role text; result jsonb;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(actor_role,'') not in ('admin','security','student','instructor') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result
  from (
    select a.id,case when actor_role='security' then null else a.reservation_id end as reservation_id,
      a.source_room_id,a.destination_room_id,a.restriction_reason,a.starts_at,a.ends_at,a.created_at,a.status,a.decided_at,
      (a.status='pending' and r.status='approved' and r.updated_at=a.reservation_version and r.room_id=a.source_room_id
        and r.release_requested_at is null and r.ends_at>statement_timestamp()
        and s.inventory_version=a.source_inventory_version and d.inventory_version=a.destination_inventory_version) as current_booking
    from private.room_relocations a join public.reservations r on r.id=a.reservation_id
      join public.rooms s on s.id=a.source_room_id join public.rooms d on d.id=a.destination_room_id
    where (actor_role in ('admin','security') or r.requester_id=auth.uid())
      and (a.status='pending' or a.decided_at>=statement_timestamp()-interval '30 days')
  ) x;
  return result;
end $$;
revoke all on function private.relocation_snapshot() from public,anon,authenticated,service_role;
grant execute on function private.relocation_snapshot() to authenticated;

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
        original_room_id,room_assigned_from,academic_series_id,academic_occurrence_no,academic_section,academic_confirmed_at,
        case when academic_series_id is not null then requester_id else null end as academic_instructor_id
      from public.reservations where ends_at>=statement_timestamp()-interval '30 days') r),'[]'::jsonb),
    'busy',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from (
      select room_id,starts_at,ends_at from public.room_busy_slots where ends_at>statement_timestamp()) s),'[]'::jsonb),
    'relocations',private.relocation_snapshot(),
    'academic_instructors',case when private.current_app_role()='admin' then private.academic_instructor_roster() else '[]'::jsonb end,
    'inventory_history',case when private.current_app_role()='admin' then private.admin_inventory_history() else '[]'::jsonb end,
    'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb)
  );
end $$;
commit;
