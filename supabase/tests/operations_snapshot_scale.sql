-- DISPOSABLE TEST FIXTURE ONLY. Bounded representative-volume smoke test,
-- not a production capacity or latency guarantee.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active');
insert into public.buildings(id,campus_name,code,name)
values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','SCALE','Scale fixture');
insert into public.rooms(building_id,code,name,floor,capacity)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R'||i,'Test room '||i,1,20
from generate_series(1,200) i;
insert into public.reservations(room_id,requester_id,starts_at,ends_at,purpose)
select r.id,case when n%2=0 then '11111111-1111-1111-1111-111111111111'::uuid
 else '22222222-2222-2222-2222-222222222222'::uuid end,
 now()+make_interval(days=>n),now()+make_interval(days=>n,hours=>1),'Scale fixture'
from public.rooms r cross join generate_series(1,10) n;
analyze public.rooms;
analyze public.reservations;
analyze public.room_work_queue;
set local role authenticated;
set local statement_timeout='10s';
\timing on
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare snap jsonb;
begin
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'rooms')<>200 or jsonb_array_length(snap->'reservations')<>1000 or jsonb_array_length(snap->'tasks')<>0 then
    raise exception 'FAIL: student snapshot scope at volume';
  end if;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare snap jsonb;
begin
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'conditions')<>200 or jsonb_array_length(snap->'reservations')<>0 or jsonb_array_length(snap->'tasks')<>2000 then
    raise exception 'FAIL: Security snapshot scope at volume';
  end if;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare snap jsonb;
begin
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'reservations')<>2000 or jsonb_array_length(snap->'tasks')<>2000 or jsonb_array_length(snap->'rooms')<>200 then
    raise exception 'FAIL: admin snapshot scope at volume';
  end if;
end $$;
\timing off
rollback;
\echo 'PASS: bounded snapshot smoke test, 200 rooms and 2000 requests, role-filtered results'
