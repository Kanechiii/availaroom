-- Durable, role-scoped in-app notices. No historic backfill or external delivery.
begin;
create table private.notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('reservation','release','academic','relocation','safety','announcement')),
  audience text not null check(audience in ('owner','staff','admin','security','student','instructor','all')),
  owner_id uuid references auth.users(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  title text not null check(char_length(btrim(title)) between 1 and 120),
  body text not null check(char_length(btrim(body)) between 1 and 2000),
  important boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp()+interval '30 days'),
  duration_days integer not null default 30 check(duration_days between 1 and 30),
  published_by uuid references auth.users(id) on delete set null,
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users(id) on delete set null,
  check ((audience='owner')=(owner_id is not null)),
  check (expires_at>created_at),
  check (kind<>'announcement' or (audience not in ('owner','staff') and reservation_id is null and room_id is null)),
  check (kind='announcement' or (withdrawn_at is null and withdrawn_by is null))
);
create table private.notification_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid not null references private.notifications(id) on delete cascade,
  read_at timestamptz not null default clock_timestamp(),
  primary key(user_id,notification_id)
);
alter table private.notifications enable row level security;
alter table private.notification_receipts enable row level security;
revoke all on private.notifications,private.notification_receipts from public,anon,authenticated,service_role;
create index notifications_owner_idx on private.notifications(owner_id,created_at desc);
create index notifications_audience_idx on private.notifications(audience,created_at desc);
create index notifications_reservation_idx on private.notifications(reservation_id);
create index notifications_room_idx on private.notifications(room_id);
create index notifications_publisher_idx on private.notifications(published_by);
create index notifications_withdrawer_idx on private.notifications(withdrawn_by);
create index notification_receipts_notice_idx on private.notification_receipts(notification_id);

-- All API authorization is based on the current membership and TOTP session.
-- These helpers have no client grants. Only the authorized wrappers use them.
create function private.require_notification_role() returns text
language plpgsql stable security invoker set search_path='' as $$
declare actor_role text:=private.current_app_role();
begin
  if auth.uid() is null or not private.has_verified_totp_session()
    or coalesce(actor_role,'') not in ('student','instructor','security','admin') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  return actor_role;
end $$;
revoke all on function private.require_notification_role() from public,anon,authenticated,service_role;

create function private.notification_visible(n private.notifications,p_role text,p_user uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select n.withdrawn_at is null and n.expires_at>statement_timestamp()
    and (n.audience='all' or n.audience=p_role
      or (n.audience='staff' and p_role in ('admin','security'))
      or (n.audience='owner' and p_role in ('student','instructor') and n.owner_id=p_user))
$$;
revoke all on function private.notification_visible(private.notifications,text,uuid) from public,anon,authenticated,service_role;

-- Source transaction emits meaningful changes, not arbitrary UPDATEs.
-- Staff get redacted operational text, never names, course or purpose.
create function private.notify_reservation_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text; detail text; category text:='reservation'; staff text:='admin';
begin
  if tg_op='INSERT' then
    if new.academic_series_id is not null then return new; end if;
    label:='Reservation requested';detail:='A room request was submitted for administrator review.';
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
    label:='Class session confirmed';detail:='An instructor confirmed the current class session. Physical room occupancy is not certified.';category:='academic';
  else return new; end if;
  insert into private.notifications(kind,audience,owner_id,reservation_id,room_id,title,body)
    values(category,'owner',new.requester_id,new.id,new.room_id,label,detail),
          (category,staff,null,new.id,new.room_id,label,detail);
  return new;
end $$;
revoke all on function private.notify_reservation_change() from public,anon,authenticated,service_role;
create trigger reservation_notifications after insert or update on public.reservations for each row execute function private.notify_reservation_change();

create function private.notify_safety_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text; detail text;
begin
  if new.state='restricted' and old.state<>'restricted' then
    label:='Room safety restriction';detail:='A room was restricted. Check current room and relocation information.';
  elsif old.state='restricted' and new.state<>'restricted' then
    label:='Restriction cleared';detail:='A restriction was cleared. This does not verify vacancy.';
  else return new; end if;
  insert into private.notifications(kind,audience,room_id,title,body,important)
    values('safety','staff',new.room_id,label,detail,new.state='restricted');
  insert into private.notifications(kind,audience,owner_id,room_id,title,body,important)
    select distinct 'safety','owner',r.requester_id,new.room_id,label,detail,new.state='restricted'
    from public.reservations r where r.room_id=new.room_id and r.status='approved' and r.ends_at>clock_timestamp();
  return new;
end $$;
revoke all on function private.notify_safety_change() from public,anon,authenticated,service_role;
create trigger condition_notifications after update on public.room_conditions for each row execute function private.notify_safety_change();

create function private.notify_relocation_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text; detail text; recipient uuid;
begin
  if tg_op='UPDATE' and new.status=old.status then return new; end if;
  case new.status
    when 'pending' then label:='Relocation proposed';detail:='A replacement room was proposed. The current assignment is unchanged until Security confirms.';
    when 'completed' then label:='Relocation confirmed';detail:='The room assignment changed. Review the current booking and relocation history.';
    when 'withdrawn' then label:='Relocation withdrawn';detail:='A proposed room change was withdrawn.';
    else return new;
  end case;
  select requester_id into recipient from public.reservations where id=new.reservation_id;
  insert into private.notifications(kind,audience,owner_id,reservation_id,room_id,title,body,important)
    values('relocation','owner',recipient,new.reservation_id,new.destination_room_id,label,detail,true),
          ('relocation','staff',null,new.reservation_id,new.destination_room_id,label,detail,true);
  return new;
end $$;
revoke all on function private.notify_relocation_change() from public,anon,authenticated,service_role;
create trigger relocation_notifications after insert or update on private.room_relocations for each row execute function private.notify_relocation_change();

-- Source operations already increment the revision in their transaction.
-- Announcement and receipt RPCs increment it only on a real change.
create function private.notification_snapshot() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor_role text:=private.require_notification_role(); result jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result
  from (
    select n.id,n.kind,n.title,n.body,n.room_id,n.important,n.created_at,n.expires_at,r.read_at
    from private.notifications n left join private.notification_receipts r
      on r.notification_id=n.id and r.user_id=auth.uid()
    where private.notification_visible(n,actor_role,auth.uid())
    order by n.created_at desc,n.id limit 100
  ) x;
  return result;
end $$;
revoke all on function private.notification_snapshot() from public,anon,authenticated,service_role;
grant execute on function private.notification_snapshot() to authenticated;

create function private.announcement_snapshot() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform private.require_inventory_admin();
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result
  from (
    select id,title,body,audience,important,created_at,expires_at,withdrawn_at
    from private.notifications where kind='announcement'
    and created_at>=statement_timestamp()-interval '30 days'
    order by created_at desc,id limit 100
  ) x;
  return result;
end $$;
revoke all on function private.announcement_snapshot() from public,anon,authenticated,service_role;
grant execute on function private.announcement_snapshot() to authenticated;

create function private.read_notifications(p_ids uuid[]) returns integer
language plpgsql security definer set search_path='' as $$
declare actor_role text:=private.require_notification_role(); n integer;
begin
  if p_ids is null or cardinality(p_ids) not between 1 and 100 or array_ndims(p_ids)<>1 or array_position(p_ids,null) is not null then
    raise exception using errcode='23514',message='INVALID_NOTIFICATION_SELECTION';
  end if;
  -- Only currently visible IDs may receive a receipt. Identical error for
  -- nonexistent, foreign, expired and withdrawn records; no ownership oracle.
  if exists(select 1 from unnest(p_ids) i(id) where not exists(
    select 1 from private.notifications x where x.id=i.id and private.notification_visible(x,actor_role,auth.uid()))) then
    raise exception using errcode='23514',message='NOTIFICATION_UNAVAILABLE';
  end if;
  insert into private.notification_receipts(user_id,notification_id)
    select auth.uid(),x.id from private.notifications x where x.id=any(p_ids) order by x.id
    on conflict(user_id,notification_id) do nothing;
  get diagnostics n=row_count;
  if n>0 then update public.operations_revision set version=version+1,updated_at=clock_timestamp() where id=1; end if;
  return n;
end $$;
revoke all on function private.read_notifications(uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.read_notifications(uuid[]) to authenticated;
create function public.read_notifications(p_ids uuid[]) returns integer
language sql security invoker set search_path='' as $$ select private.read_notifications(p_ids) $$;
revoke all on function public.read_notifications(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.read_notifications(uuid[]) to authenticated;

create function private.publish_announcement(p_id uuid,p_audience text,p_title text,p_body text,p_important boolean,p_days integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare existing private.notifications%rowtype; stamp timestamptz;
begin
  perform private.require_inventory_admin();
  if p_id is null or p_audience is null or p_audience not in ('all','student','instructor','security','admin')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 120
    or p_body is null or char_length(btrim(p_body)) not between 1 and 2000
    or p_important is null or p_days is null or p_days not between 1 and 30 then
    raise exception using errcode='23514',message='INVALID_ANNOUNCEMENT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('announcement:'||p_id::text,0));
  select * into existing from private.notifications where id=p_id;
  if found then
    if existing.kind='announcement' and existing.published_by=auth.uid()
      and (existing.audience,existing.title,existing.body,existing.important,existing.duration_days)
      is not distinct from (p_audience,btrim(p_title),btrim(p_body),p_important,p_days) then return p_id; end if;
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  stamp:=clock_timestamp();
  insert into private.notifications(id,kind,audience,title,body,important,created_at,expires_at,duration_days,published_by)
    values(p_id,'announcement',p_audience,btrim(p_title),btrim(p_body),p_important,stamp,stamp+p_days*interval '24 hours',p_days,auth.uid());
  update public.operations_revision set version=version+1,updated_at=clock_timestamp() where id=1;
  return p_id;
end $$;
revoke all on function private.publish_announcement(uuid,text,text,text,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function private.publish_announcement(uuid,text,text,text,boolean,integer) to authenticated;
create function public.publish_announcement(p_id uuid,p_audience text,p_title text,p_body text,p_important boolean,p_days integer)
returns uuid language sql security invoker set search_path='' as $$
  select private.publish_announcement(p_id,p_audience,p_title,p_body,p_important,p_days)
$$;
revoke all on function public.publish_announcement(uuid,text,text,text,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function public.publish_announcement(uuid,text,text,text,boolean,integer) to authenticated;

create function private.withdraw_announcement(p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform private.require_inventory_admin();
  update private.notifications set withdrawn_at=clock_timestamp(),withdrawn_by=auth.uid()
    where id=p_id and kind='announcement' and withdrawn_at is null returning id into result;
  if found then
    update public.operations_revision set version=version+1,updated_at=clock_timestamp() where id=1;
  elsif not exists(select 1 from private.notifications where id=p_id and kind='announcement' and withdrawn_at is not null) then
    raise exception using errcode='23514',message='NOTIFICATION_UNAVAILABLE';
  end if;
  return p_id;
end $$;
revoke all on function private.withdraw_announcement(uuid) from public,anon,authenticated,service_role;
grant execute on function private.withdraw_announcement(uuid) to authenticated;
create function public.withdraw_announcement(p_id uuid) returns uuid
language sql security invoker set search_path='' as $$ select private.withdraw_announcement(p_id) $$;
revoke all on function public.withdraw_announcement(uuid) from public,anon,authenticated,service_role;
grant execute on function public.withdraw_announcement(uuid) to authenticated;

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
    'notifications',private.notification_snapshot(),
    'announcements',case when private.current_app_role()='admin' then private.announcement_snapshot() else '[]'::jsonb end,
    'academic_instructors',case when private.current_app_role()='admin' then private.academic_instructor_roster() else '[]'::jsonb end,
    'inventory_history',case when private.current_app_role()='admin' then private.admin_inventory_history() else '[]'::jsonb end,
    'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb)
  );
end $$;
commit;
