-- Keep actor identity private. A null actor represents a system-generated event.
begin;
set local lock_timeout='5s';
alter table private.notifications add column actor_id uuid;
alter table private.notifications alter column actor_id set default auth.uid();

-- Older announcements have an explicit publisher. Only attribute other
-- historical events when the triggering owner is unambiguous.
update private.notifications set actor_id=published_by where published_by is not null;
update private.notifications set actor_id=owner_id
where audience='owner' and title in ('Reservation requested','Release proposed','Class session confirmed');

-- The same predicate controls the snapshot, unread counts and receipt writes.
create or replace function private.notification_visible(n private.notifications,p_role text,p_user uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select n.withdrawn_at is null and n.expires_at>statement_timestamp()
    and n.actor_id is distinct from p_user
    and (n.audience='all' or n.audience=p_role
      or (n.audience='staff' and p_role in ('admin','security'))
      or (n.audience='owner' and p_role in ('student','instructor') and n.owner_id=p_user))
$$;
revoke all on function private.notification_visible(private.notifications,text,uuid) from public,anon,authenticated,service_role;
commit;
