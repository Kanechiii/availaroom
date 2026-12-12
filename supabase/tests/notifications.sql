-- Disposable fixtures only.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','other-student@example.invalid'),
 ('66666666-6666-6666-6666-666666666666','suspended@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','student','active'),
 ('66666666-6666-6666-6666-666666666666','admin','suspended');
insert into public.buildings(id,campus_name,code,name) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','NOTICE','Fixture building');
insert into public.rooms(id,building_id,code,name,floor,capacity) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Source',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R2','Destination',1,30);
do $$ begin
  if has_table_privilege('authenticated','private.notifications','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','private.notification_receipts','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.read_notifications(uuid[])','EXECUTE')
    or has_function_privilege('anon','public.publish_announcement(uuid,text,text,text,boolean,integer)','EXECUTE')
    or has_function_privilege('anon','public.withdraw_announcement(uuid)','EXECUTE')
    or exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename in ('notifications','notification_receipts')) then raise exception 'FAIL: notification grants'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.submit_room_request('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','Private course','Private purpose');
select public.submit_room_request('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','Private course','Private purpose');
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>0 then raise exception 'FAIL: sender received their own request'; end if;
  begin perform public.publish_announcement(gen_random_uuid(),'all','Invalid','Not authorized',false,1); raise exception 'FAIL: student publish'; exception when insufficient_privilege then null; end;
  begin perform private.announcement_snapshot(); raise exception 'FAIL: student management access'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.set_reservation_status(id,'approved',updated_at) from public.reservations where request_key='10000000-0000-4000-8000-000000000001';
select public.publish_announcement('20000000-0000-4000-8000-000000000001','all','Campus update','Fixture announcement',false,2);
select public.publish_announcement('20000000-0000-4000-8000-000000000001','all','Campus update','Fixture announcement',false,2);
select public.publish_announcement('20000000-0000-4000-8000-000000000002','instructor','Faculty notice','Fixture faculty notice',true,1);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>1
    or public.operations_snapshot()->'notifications'->0->>'title' is distinct from 'Reservation requested' then raise exception 'FAIL: admin must only receive the incoming request'; end if;
  begin perform public.read_notifications(array['20000000-0000-4000-8000-000000000001']::uuid[]); raise exception 'FAIL: publisher read own announcement'; exception when check_violation then null; end;
  if jsonb_array_length(public.operations_snapshot()->'announcements')<>2 then raise exception 'FAIL: duplicate announcement'; end if;
  begin perform public.publish_announcement('20000000-0000-4000-8000-000000000001','all','Changed','Fixture announcement',false,2); raise exception 'FAIL: changed payload replay'; exception when unique_violation then null; end;
  begin perform public.publish_announcement(gen_random_uuid(),'all','Title','Body',false,31); raise exception 'FAIL: unbounded lifetime'; exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000001','flag',0,'Water leak');
do $$
declare snap jsonb:=public.operations_snapshot();
begin
  if jsonb_array_length(snap->'notifications')<>2 or jsonb_array_length(snap->'announcements')<>0
    or snap::text like '%Private course%' or snap::text like '%Private purpose%' then raise exception 'FAIL: staff scope'; end if;
  begin perform public.withdraw_announcement('20000000-0000-4000-8000-000000000001'); raise exception 'FAIL: security withdrawal'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.propose_room_relocation('30000000-0000-4000-8000-000000000001',id,updated_at,'aaaaaaaa-0000-0000-0000-000000000002',true)
from public.reservations where request_key='10000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.confirm_room_relocation('30000000-0000-4000-8000-000000000001',1,0,true,false);
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare ids uuid[]; rev bigint; h jsonb;
begin
  h:=public.operations_snapshot()->'notifications';
  if jsonb_array_length(h)<>5 or exists(select 1 from jsonb_array_elements(h) n where n ? 'actor_id' or n ? 'owner_id' or n ? 'reservation_id' or n ? 'published_by' or n ? 'audience') then raise exception 'FAIL: owner history'; end if;
  select array_agg((n->>'id')::uuid) into ids from jsonb_array_elements(h) n;
  rev:=(public.operations_snapshot()->>'revision')::bigint;
  if public.read_notifications(ids)<>5 or public.read_notifications(ids)<>0 then raise exception 'FAIL: read idempotency'; end if;
  if (public.operations_snapshot()->>'revision')::bigint<>rev+1 then raise exception 'FAIL: read revision'; end if;
  if exists(select 1 from jsonb_array_elements(public.operations_snapshot()->'notifications') n where n->>'read_at' is null) then raise exception 'FAIL: read persistence'; end if;
  begin perform public.read_notifications(array['20000000-0000-4000-8000-000000000002']::uuid[]); raise exception 'FAIL: foreign receipt'; exception when check_violation then if sqlerrm<>'NOTIFICATION_UNAVAILABLE' then raise; end if; end;
  begin perform public.read_notifications(array[]::uuid[]); raise exception 'FAIL: empty selection'; exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>1 or (public.operations_snapshot()->'notifications'->0->>'read_at') is not null then raise exception 'FAIL: different student isolation'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>2 or exists(select 1 from jsonb_array_elements(public.operations_snapshot()->'notifications') n where n->>'read_at' is not null) then raise exception 'FAIL: instructor target and receipt isolation'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.withdraw_announcement('20000000-0000-4000-8000-000000000001');
select public.withdraw_announcement('20000000-0000-4000-8000-000000000001');
select public.publish_announcement('20000000-0000-4000-8000-000000000001','all','Campus update','Fixture announcement',false,2);
select set_config('request.jwt.claims','{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>0 then raise exception 'FAIL: withdrawal did not hide notice'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"66666666-6666-6666-6666-666666666666","session_id":"66666666-6666-6666-6666-666666666666","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  begin perform private.notification_snapshot(); raise exception 'FAIL: suspended read'; exception when insufficient_privilege then null; end;
  begin perform public.read_notifications(array['20000000-0000-4000-8000-000000000002']::uuid[]); raise exception 'FAIL: suspended receipt'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal1","amr":[{"method":"password"}]}',true);
do $$ begin
  begin perform private.notification_snapshot(); raise exception 'FAIL: AAL1 inbox'; exception when insufficient_privilege then null; end;
  begin perform public.publish_announcement(gen_random_uuid(),'all','Title','Body',false,1); raise exception 'FAIL: AAL1 publish'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Expiration and bounded inbox size with actual records, not fake current UI.
update private.notifications set expires_at=clock_timestamp()-interval '1 second',created_at=clock_timestamp()-interval '2 days' where id='20000000-0000-4000-8000-000000000002';
insert into private.notifications(kind,audience,title,body) select 'announcement','all','Fixture '||i,'Fixture body' from generate_series(1,105) i;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'notifications')<>100
    or exists(select 1 from jsonb_array_elements(public.operations_snapshot()->'notifications') n where n->>'id'='20000000-0000-4000-8000-000000000002') then raise exception 'FAIL: bounded expiry scope'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private.notification_receipts where user_id='11111111-1111-1111-1111-111111111111')<>5
    or not exists(select 1 from private.notifications where id='20000000-0000-4000-8000-000000000001' and published_by='44444444-4444-4444-4444-444444444444' and withdrawn_by=published_by) then raise exception 'FAIL: persistent audit or receipt'; end if;
end $$;
rollback;
\echo 'PASS: persistent notices, role targeting, privacy, receipt isolation, idempotency, withdrawal, expiry and bounded inbox'
