-- Live reservation operations. No prototype inventory or account provisioning.
-- All new operations require an active database membership and TOTP AAL2.
begin;
create function private.has_verified_totp_session()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and (select auth.jwt()->>'aal') = 'aal2'
    and jsonb_typeof((select auth.jwt()->'amr')) = 'array'
    and ((select auth.jwt()->'amr') @> '[{"method":"totp"}]'::jsonb
      or (select auth.jwt()->'amr') @> '["totp"]'::jsonb),
    false
  )
$$;
revoke all on function private.has_verified_totp_session() from public, anon, authenticated, service_role;
grant execute on function private.has_verified_totp_session() to authenticated;

-- Restrictive policies AND with the existing ownership and role policies.
create policy buildings_require_totp on public.buildings
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy rooms_require_totp on public.rooms
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy reservations_require_totp on public.reservations
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));
create policy busy_slots_require_totp on public.room_busy_slots
  as restrictive for all to authenticated
  using ((select private.has_verified_totp_session()))
  with check ((select private.has_verified_totp_session()));

-- Consolidate permissive UPDATE policies without changing role/owner scope.
drop policy reservations_owner_cancel on public.reservations;
drop policy reservations_mfa_admin_review on public.reservations;
create policy reservations_authorized_update on public.reservations
  for update to authenticated
  using (
    ((select private.current_app_role()) in ('student','instructor')
      and requester_id=(select auth.uid()) and status in ('pending','approved')
      and starts_at > statement_timestamp())
    or ((select private.can_review_reservations()) and status in ('pending','approved'))
  )
  with check (
    ((select private.current_app_role()) in ('student','instructor')
      and requester_id=(select auth.uid()) and status='cancelled')
    or ((select private.can_review_reservations()) and status in ('approved','rejected','cancelled'))
  );
comment on function private.has_verified_totp_session() is
  'Requires trusted JWT subject, AAL2 and TOTP AMR; does not detect factor revocation before token refresh or expiry.';

alter table public.reservations
  add column course text not null default '' check (char_length(course)<=120),
  add column release_requested_at timestamptz,
  add column released_at timestamptz;
alter table public.reservations add constraint reservation_release_consistent
  check (released_at is null or (release_requested_at is not null and status='cancelled' and released_at>=release_requested_at));
grant insert (course) on public.reservations to authenticated;

create table public.room_conditions (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  state text not null default 'unknown' check (state in ('unknown','vacant','occupied','restricted')),
  observed_at timestamptz,
  restriction_reason text,
  version integer not null default 0 check (version>=0),
  updated_at timestamptz not null default now(),
  check ((state='restricted' and restriction_reason is not null) or (state<>'restricted' and restriction_reason is null)),
  check (restriction_reason is null or restriction_reason in ('Aircon maintenance','Light replacement','Electrical repair','Projector repair','Furniture repair','Door repair','Water leak','Sanitation','Other safety issue'))
);
create table public.room_work_queue (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null unique references public.reservations(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null check (status in ('pending','approved','rejected','cancelled')),
  release_requested_at timestamptz,
  released_at timestamptz,
  updated_at timestamptz not null default now()
);
create index room_work_queue_room_time_idx on public.room_work_queue(room_id,starts_at,ends_at);
create index room_work_queue_pending_idx on public.room_work_queue(starts_at) where status='pending';
create table private.room_action_events (
  id bigint generated always as identity primary key,
  room_id uuid references public.rooms(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  reason text,
  occurred_at timestamptz not null default now()
);
create index room_action_events_room_idx on private.room_action_events(room_id,occurred_at);
create index room_action_events_actor_idx on private.room_action_events(actor_id);
-- Realtime carries only an invalidation signal, never identities or booking details.
create table public.operations_revision (
  id integer primary key check (id=1),
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.operations_revision(id) values(1);

alter table public.room_conditions enable row level security;
alter table public.room_work_queue enable row level security;
alter table public.operations_revision enable row level security;
alter table private.room_action_events enable row level security;
revoke all on public.room_conditions,public.room_work_queue,public.operations_revision,private.room_action_events from public,anon,authenticated,service_role;
revoke all on sequence private.room_action_events_id_seq from public,anon,authenticated,service_role;
grant select on public.room_conditions,public.operations_revision to authenticated;
-- Exclude the internal link and any requester information from Security.
grant select (id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at) on public.room_work_queue to authenticated;
grant select on public.room_conditions,public.room_work_queue,public.operations_revision to service_role;
create policy room_conditions_members_read on public.room_conditions for select to authenticated using (
  (select private.has_verified_totp_session()) and (select private.current_app_role()) is not null
  and exists(select 1 from public.rooms r where r.id=room_conditions.room_id)
);
create policy room_work_staff_read on public.room_work_queue for select to authenticated using (
  (select private.has_verified_totp_session()) and (select private.current_app_role()) in ('security','admin')
);
create policy operations_revision_members_read on public.operations_revision for select to authenticated using (
  (select private.has_verified_totp_session()) and (select private.current_app_role()) is not null
);

-- Inventory is entered by verified admins from campus records; no hardcoded seed.
grant insert (campus_name,code,name) on public.buildings to authenticated;
grant insert (building_id,code,name,floor,capacity) on public.rooms to authenticated;
create policy buildings_admin_create on public.buildings for insert to authenticated with check (
  (select private.has_verified_totp_session()) and (select private.current_app_role())='admin' and active
);
create policy rooms_admin_create on public.rooms for insert to authenticated with check (
  (select private.has_verified_totp_session()) and (select private.current_app_role())='admin' and active
  and exists(select 1 from public.buildings b where b.id=rooms.building_id and b.active)
);

create function private.initialize_room_condition() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.room_conditions(room_id) values(new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function private.initialize_room_condition() from public,anon,authenticated,service_role;
create trigger initialize_room_condition after insert on public.rooms for each row execute function private.initialize_room_condition();
insert into public.room_conditions(room_id) select id from public.rooms on conflict do nothing;

-- Serialize restriction changes and booking approval against the same room.
-- The original immutable-field/interval/overlap trigger remains in force.
create function private.guard_reservation_room() returns trigger language plpgsql security definer set search_path=''
as $$
declare blocked boolean;
begin
  if tg_op='INSERT' or (new.status='approved' and old.status<>'approved') then
    perform 1 from public.rooms where id=new.room_id and active for update;
    if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
    select state='restricted' into blocked from public.room_conditions where room_id=new.room_id;
    if blocked then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_reservation_room() from public,anon,authenticated,service_role;
create trigger reservation_room_guard before insert or update on public.reservations for each row execute function private.guard_reservation_room();

create function private.sync_room_work_queue() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.room_work_queue(reservation_id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at)
  values(new.id,new.room_id,new.starts_at,new.ends_at,new.status,new.release_requested_at,new.released_at,new.updated_at)
  on conflict(reservation_id) do update set status=excluded.status,release_requested_at=excluded.release_requested_at,released_at=excluded.released_at,updated_at=excluded.updated_at;
  return new;
end $$;
revoke all on function private.sync_room_work_queue() from public,anon,authenticated,service_role;
create trigger reservation_work_queue after insert or update on public.reservations for each row execute function private.sync_room_work_queue();
insert into public.room_work_queue(reservation_id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at)
select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at from public.reservations;

create function private.bump_operations_revision() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update public.operations_revision set version=version+1,updated_at=clock_timestamp() where id=1;
  return null;
end $$;
revoke all on function private.bump_operations_revision() from public,anon,authenticated,service_role;
create trigger buildings_revision after insert or update or delete on public.buildings for each statement execute function private.bump_operations_revision();
create trigger rooms_revision after insert or update or delete on public.rooms for each statement execute function private.bump_operations_revision();
create trigger reservations_revision after insert or update or delete on public.reservations for each statement execute function private.bump_operations_revision();
create trigger conditions_revision after insert or update or delete on public.room_conditions for each statement execute function private.bump_operations_revision();
-- The local PostgreSQL fixture has no built-in Supabase publication.
do $$
begin
  if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='operations_revision') then
    alter publication supabase_realtime add table public.operations_revision;
  end if;
end $$;

-- Private, explicitly authorized transaction entry points. The public RPCs are
-- invoker wrappers; no public SECURITY DEFINER endpoint and no client write
-- grant on observation, queue, event or revision tables.
create function private.change_room_condition(p_room_id uuid,p_action text,p_version integer,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare actor_role text; cur public.room_conditions%rowtype; new_state text;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or actor_role is null
    or not ((actor_role='security' and p_action in ('vacant','occupied','flag')) or (actor_role='admin' and p_action='clear'))
  then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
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
revoke all on function private.change_room_condition(uuid,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function private.change_room_condition(uuid,text,integer,text) to authenticated;
create function public.change_room_condition(p_room_id uuid,p_action text,p_version integer,p_reason text default null)
returns void language sql security invoker set search_path=''
as $$ select private.change_room_condition(p_room_id,p_action,p_version,p_reason) $$;
revoke all on function public.change_room_condition(uuid,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.change_room_condition(uuid,text,integer,text) to authenticated;

create function private.propose_room_release(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.reservations%rowtype;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'') not in ('student','instructor') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select * into r from public.reservations where id=p_reservation_id and requester_id=auth.uid() for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='40001',message='STALE_RESERVATION'; end if;
  if r.status<>'approved' or r.starts_at>statement_timestamp() or r.ends_at<=statement_timestamp() or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  update public.reservations set release_requested_at=clock_timestamp() where id=r.id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'propose_release');
end $$;
revoke all on function private.propose_room_release(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function private.propose_room_release(uuid,timestamptz) to authenticated;
create function public.propose_room_release(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns void language sql security invoker set search_path=''
as $$ select private.propose_room_release(p_reservation_id,p_expected_updated_at) $$;
revoke all on function public.propose_room_release(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.propose_room_release(uuid,timestamptz) to authenticated;

create function private.confirm_room_release(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer)
returns void language plpgsql security definer set search_path=''
as $$
declare link public.room_work_queue%rowtype; r public.reservations%rowtype; c public.room_conditions%rowtype;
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
  if r.status<>'approved' or r.release_requested_at is null or r.starts_at>statement_timestamp() or r.ends_at<=statement_timestamp() then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  -- The officer's explicit confirmation attests that the room is physically vacant.
  -- Cancelling the approved interval removes it from the occupancy projection.
  update public.reservations set status='cancelled',released_at=clock_timestamp() where id=r.id;
  update public.room_conditions set state='vacant',observed_at=clock_timestamp(),restriction_reason=null,version=version+1,updated_at=clock_timestamp() where room_id=r.room_id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'confirm_release');
end $$;
revoke all on function private.confirm_room_release(uuid,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function private.confirm_room_release(uuid,timestamptz,integer) to authenticated;
create function public.confirm_room_release(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer)
returns void language sql security invoker set search_path=''
as $$ select private.confirm_room_release(p_task_id,p_expected_updated_at,p_room_version) $$;
revoke all on function public.confirm_room_release(uuid,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function public.confirm_room_release(uuid,timestamptz,integer) to authenticated;

-- Idempotent submission with the caller's own UUID key. No privileged writes.
create function public.submit_room_request(p_room_id uuid,p_request_key uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_course text,p_purpose text)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare existing public.reservations%rowtype; result_id uuid;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'') not in ('student','instructor') then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_request_key is null then raise exception using errcode='23514',message='INVALID_REQUEST'; end if;
  select * into existing from public.reservations where requester_id=auth.uid() and request_key=p_request_key;
  if not found then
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
revoke all on function public.submit_room_request(uuid,uuid,timestamptz,timestamptz,text,text) from public,anon,authenticated,service_role;
grant execute on function public.submit_room_request(uuid,uuid,timestamptz,timestamptz,text,text) to authenticated;

-- One statement snapshot. RLS remains effective; clients never select
-- restricted reservation IDs from the occupancy/work queue projections.
create function public.operations_snapshot() returns jsonb language plpgsql stable security invoker set search_path=''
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
      select id,room_id,starts_at,ends_at,course,purpose,status,updated_at,release_requested_at,released_at
      from public.reservations where ends_at>=statement_timestamp()-interval '30 days') r),'[]'::jsonb),
    'busy',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from (
      select room_id,starts_at,ends_at from public.room_busy_slots where ends_at>statement_timestamp()) s),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb)
  );
end $$;
revoke all on function public.operations_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.operations_snapshot() to authenticated;
commit;
