-- Historical fixtures are isolated and rolled back. Bypass only the
-- future-only insert validator to construct known past booking intervals.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','suspended@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','admin','suspended');
insert into public.buildings(id,campus_name,code,name) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','A','Building A'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Test campus','B','Building B');
insert into public.rooms(id,building_id,code,name,floor,capacity) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Source',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000002','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','R2','Destination',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000003','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','R3','Vacant',1,30);
select set_config('test.report_day',((now() at time zone 'Asia/Manila')::date-2)::text,true);
alter table public.reservations disable trigger reservation_validate;
do $$
declare t timestamptz:=current_setting('test.report_day')::date::timestamp at time zone 'Asia/Manila';
begin
  -- 2h source, 1h destination, then early release (original interval 4h).
  insert into public.reservations(id,room_id,original_room_id,room_assigned_from,requester_id,starts_at,ends_at,purpose,status,created_at,release_requested_at,released_at)
  values('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001',t+interval '10 hours',
    '11111111-1111-1111-1111-111111111111',t+interval '8 hours',t+interval '12 hours','Private report fixture','cancelled',t,t+interval '10 hours 30 minutes',t+interval '11 hours');
  insert into private.room_relocations(id,reservation_id,reservation_version,source_room_id,destination_room_id,source_inventory_version,destination_inventory_version,restriction_reason,starts_at,ends_at,created_at,status,decided_at)
  values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',t,'aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002',0,0,'Water leak',t+interval '8 hours',t+interval '12 hours',t+interval '9 hours','completed',t+interval '10 hours');
  -- Class spans local midnight: 1h on each day. Cohort counts creation once.
  insert into public.reservations(id,room_id,requester_id,starts_at,ends_at,course,purpose,status,created_at,academic_series_id,academic_occurrence_no,academic_section)
  values('10000000-0000-4000-8000-000000000002','aaaaaaaa-0000-0000-0000-000000000003','22222222-2222-2222-2222-222222222222',t+interval '23 hours',t+interval '25 hours','Private course','Scheduled academic class','approved',t+interval '1 hour','30000000-0000-4000-8000-000000000001',1,'Private section');
  insert into public.reservations(room_id,requester_id,starts_at,ends_at,purpose,status,created_at)
  values('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',t+interval '13 hours',t+interval '14 hours','Rejected fixture','rejected',t+interval '1 hour');
  insert into private.room_action_events(room_id,action,reason,occurred_at) values
    ('aaaaaaaa-0000-0000-0000-000000000001','flag','Water leak',t+interval '9 hours'),
    ('aaaaaaaa-0000-0000-0000-000000000002','confirm_release',null,t+interval '11 hours'),
    ('aaaaaaaa-0000-0000-0000-000000000001','clear',null,t+interval '1 day 8 hours');
end $$;
alter table public.reservations enable trigger reservation_validate;
update public.room_conditions set state='restricted',restriction_reason='Water leak',observed_at=clock_timestamp() where room_id='aaaaaaaa-0000-0000-0000-000000000001';
update public.room_conditions set state='occupied',observed_at=clock_timestamp()-interval '16 minutes' where room_id='aaaaaaaa-0000-0000-0000-000000000002';
update public.room_conditions set state='vacant',observed_at=clock_timestamp() where room_id='aaaaaaaa-0000-0000-0000-000000000003';
do $$ begin
  if has_function_privilege('anon','public.admin_operations_report(date,date,uuid)','EXECUTE') then raise exception 'FAIL: anonymous reporting'; end if;
end $$;
set local role authenticated;
do $$
declare claims jsonb;
begin
  foreach claims in array array[
    '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal1","amr":[{"method":"password"}]}'::jsonb,
    '{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    begin perform public.admin_operations_report(current_date-2,current_date-2,null);raise exception 'FAIL: unauthorized report';exception when insufficient_privilege then null;end;
    begin perform private.admin_operations_report(current_date-2,current_date-2,null);raise exception 'FAIL: unauthorized private report';exception when insufficient_privilege then null;end;
  end loop;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare d date:=current_setting('test.report_day')::date; h jsonb; a jsonb; b jsonb; rev bigint;
begin
  rev:=(public.operations_snapshot()->>'revision')::bigint;
  h:=public.admin_operations_report(d,d+1,null);
  if h->'totals'<> '{"requests":2,"classes":1,"flags":1,"clearances":1,"releases":1,"relocations":1,"allocated_seconds":18000}'::jsonb
    or h->'cohort'<>'{"pending":0,"approved":1,"rejected":1,"cancelled":1}'::jsonb
    or h->'conditions'<>'{"active_rooms":3,"inactive_rooms":0,"restricted":1,"verified_vacant":1,"verified_occupied":0,"unverified":1}'::jsonb
    or (h->'daily'->0->>'allocated_seconds')::numeric<>14400 or (h->'daily'->1->>'allocated_seconds')::numeric<>3600
    or jsonb_array_length(h->'rooms')<>3 or (h->>'revision')::bigint<>rev
    or h::text like '%Private%' or h::text like '%requester_id%' or h::text like '%actor_id%' or h::text like '%@example.invalid%' then
    raise exception 'FAIL: report aggregation or privacy: %',h;
  end if;
  a:=public.admin_operations_report(d,d+1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  b:=public.admin_operations_report(d,d+1,'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
  if (a->'totals'->>'allocated_seconds')::numeric<>7200 or (b->'totals'->>'allocated_seconds')::numeric<>10800
    or (a->'totals'->>'relocations')::integer<>1 or (b->'totals'->>'relocations')::integer<>0
    or (a->'totals'->>'requests')::integer<>2 or (b->'totals'->>'classes')::integer<>1 then raise exception 'FAIL: building attribution';end if;
  h:=public.admin_operations_report(d-2,d-1,null);
  if (h->'totals'->>'allocated_seconds')::numeric<>0 or (h->'totals'->>'requests')::integer<>0
    or jsonb_array_length(h->'daily')<>2 or jsonb_array_length(h->'rooms')<>0 then raise exception 'FAIL: empty period';end if;
  begin perform public.admin_operations_report(d-90,d,null);raise exception 'FAIL: oversized period';exception when check_violation then null;end;
  begin perform public.admin_operations_report(d,d+5,null);raise exception 'FAIL: future period';exception when check_violation then null;end;
  begin perform public.admin_operations_report(d+1,d,null);raise exception 'FAIL: reversed period';exception when check_violation then null;end;
  begin perform public.admin_operations_report(d,d,gen_random_uuid());raise exception 'FAIL: unknown building';exception when check_violation then null;end;
  if (public.operations_snapshot()->>'revision')::bigint<>rev then raise exception 'FAIL: report changed revision';end if;
end $$;
reset role;
rollback;
\echo 'PASS: administrative report scope, PHT day boundaries, relocation segments, early release, current observations, privacy and read-only behavior'
