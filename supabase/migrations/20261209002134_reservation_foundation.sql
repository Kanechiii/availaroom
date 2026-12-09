-- Additive booking foundation. Existing profiles, memberships and Auth settings are untouched.
begin;
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  campus_name text not null check (char_length(btrim(campus_name)) between 1 and 120),
  code text not null check (char_length(btrim(code)) between 1 and 32),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (campus_name, code)
);
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete restrict,
  code text not null check (char_length(btrim(code)) between 1 and 40),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  floor smallint not null,
  capacity integer check (capacity is null or capacity > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (building_id, code)
);
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete restrict,
  requester_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  request_key uuid not null default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  purpose text not null check (char_length(btrim(purpose)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_valid_interval check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at),
  constraint reservation_request_key_unique unique (requester_id, request_key),
  -- Half-open intervals allow back-to-back bookings. Pending requests do not hold a room.
  constraint reservation_no_approved_overlap exclude using gist
    (room_id extensions.gist_uuid_ops with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (status = 'approved')
);
create index reservations_room_idx on public.reservations(room_id);
create index reservations_requester_created_idx on public.reservations(requester_id, created_at desc);
create index reservations_pending_idx on public.reservations(created_at, id) where status='pending';

-- An intentionally limited projection of approved occupancy: no names, purposes or requester IDs.
create table public.room_busy_slots (
  reservation_id uuid primary key references public.reservations(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (ends_at > starts_at)
);
create index room_busy_slots_room_time_idx on public.room_busy_slots(room_id, starts_at, ends_at);

-- Internal audit history is never exposed to browser clients.
create table private.reservation_events (
  id bigint generated always as identity primary key,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  previous_status text,
  new_status text not null,
  occurred_at timestamptz not null default now()
);
create index reservation_events_reservation_idx on private.reservation_events(reservation_id, occurred_at);
create index reservation_events_actor_idx on private.reservation_events(actor_id);

alter table public.buildings enable row level security;
alter table public.rooms enable row level security;
alter table public.reservations enable row level security;
alter table public.room_busy_slots enable row level security;
alter table private.reservation_events enable row level security;

revoke all on public.buildings, public.rooms, public.reservations, public.room_busy_slots
  from public, anon, authenticated, service_role;
revoke all on private.reservation_events from public, anon, authenticated, service_role;
revoke all on sequence private.reservation_events_id_seq from public, anon, authenticated, service_role;

grant select on public.buildings, public.rooms, public.reservations to authenticated;
grant insert (room_id, request_key, starts_at, ends_at, purpose) on public.reservations to authenticated;
grant update (status) on public.reservations to authenticated;
grant select (room_id, starts_at, ends_at) on public.room_busy_slots to authenticated;
grant select, insert, update, delete on public.buildings, public.rooms, public.reservations to service_role;
grant select on public.room_busy_slots to service_role;

-- MFA is mandatory for browser-based privileged review, not for ordinary sign-in.
create function private.can_review_reservations()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce(private.current_app_role() = 'admin' and (select auth.jwt()->>'aal') = 'aal2', false)
$$;
revoke all on function private.can_review_reservations() from public, anon, authenticated, service_role;
grant execute on function private.can_review_reservations() to authenticated;

create policy buildings_active_members_read on public.buildings
  for select to authenticated using (active and (select private.current_app_role()) is not null);
create policy rooms_active_members_read on public.rooms
  for select to authenticated using (
    active and (select private.current_app_role()) is not null
    and exists (select 1 from public.buildings b where b.id=rooms.building_id and b.active)
  );
create policy reservations_owner_or_mfa_admin_read on public.reservations
  for select to authenticated using (
    ((select private.current_app_role()) in ('student','instructor') and requester_id=(select auth.uid()))
    or (select private.can_review_reservations())
  );
create policy reservations_owner_submit on public.reservations
  for insert to authenticated with check (
    (select private.current_app_role()) in ('student','instructor')
    and requester_id=(select auth.uid()) and status='pending'
    and starts_at > statement_timestamp()
    and exists (select 1 from public.rooms r where r.id=reservations.room_id and r.active)
  );
create policy reservations_owner_cancel on public.reservations
  for update to authenticated
  using ((select private.current_app_role()) in ('student','instructor') and requester_id=(select auth.uid()) and status in ('pending','approved') and starts_at > statement_timestamp())
  with check ((select private.current_app_role()) in ('student','instructor') and requester_id=(select auth.uid()) and status='cancelled');
create policy reservations_mfa_admin_review on public.reservations
  for update to authenticated
  using ((select private.can_review_reservations()) and status in ('pending','approved'))
  with check ((select private.can_review_reservations()) and status in ('approved','rejected','cancelled'));
create policy busy_slots_active_members_read on public.room_busy_slots
  for select to authenticated using ((select private.current_app_role()) is not null);

-- Validate lifecycle and keep request fields immutable after creation.
-- This trigger is invoker security. No dynamic SQL.
create function private.validate_reservation()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    if new.status <> 'pending' or new.starts_at <= statement_timestamp() then
      raise exception using errcode='23514', message='New reservations must be pending and start in the future';
    end if;
  else
    if (new.id, new.room_id, new.requester_id, new.request_key, new.starts_at, new.ends_at, new.purpose, new.created_at)
        is distinct from (old.id, old.room_id, old.requester_id, old.request_key, old.starts_at, old.ends_at, old.purpose, old.created_at) then
      raise exception using errcode='23514', message='Reservation request fields are immutable; cancel and submit a new request';
    end if;
    if new.status <> old.status and not (
      (old.status='pending' and new.status in ('approved','rejected','cancelled'))
      or (old.status='approved' and new.status='cancelled')
    ) then
      raise exception using errcode='23514', message='Invalid reservation status transition';
    end if;
    if new.status='approved' and old.status<>'approved' and new.starts_at <= statement_timestamp() then
      raise exception using errcode='23514', message='Cannot approve a reservation that has already started';
    end if;
    new.updated_at := now();
  end if;
  if (tg_op='INSERT' or (new.status='approved' and old.status<>'approved')) then
    if not exists (
      select 1 from public.rooms r join public.buildings b on b.id=r.building_id
      where r.id=new.room_id and r.active and b.active
    ) then
      raise exception using errcode='23514', message='Room or building is unavailable';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.validate_reservation() from public, anon, authenticated, service_role;
create trigger reservation_validate before insert or update on public.reservations
  for each row execute function private.validate_reservation();

-- A restricted, non-exposed trigger performs the minimum privileged writes.
-- Caller must already have passed the reservation table's grants and RLS.
create function private.sync_reservation_state()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op='UPDATE' and new.status=old.status then return new; end if;
  if new.status='approved' then
    insert into public.room_busy_slots(reservation_id,room_id,starts_at,ends_at)
    values (new.id,new.room_id,new.starts_at,new.ends_at);
  elsif tg_op='UPDATE' and old.status='approved' then
    delete from public.room_busy_slots where reservation_id=new.id;
  end if;
  insert into private.reservation_events(reservation_id,actor_id,previous_status,new_status)
  values(new.id,auth.uid(),case when tg_op='UPDATE' then old.status else null end,new.status);
  return new;
end;
$$;
revoke all on function private.sync_reservation_state() from public, anon, authenticated, service_role;
create trigger reservation_sync after insert or update on public.reservations
  for each row execute function private.sync_reservation_state();

comment on table public.room_busy_slots is 'Approved occupancy only; client column grants exclude the internal reservation ID.';
comment on table private.reservation_events is 'Internal lifecycle history, cascades with the reservation; not a tamper-proof long-term audit log.';
commit;
