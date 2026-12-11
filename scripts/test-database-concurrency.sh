#!/usr/bin/env bash
# Multiple real PostgreSQL connections, exclusively the local disposable CI DB.
set -euo pipefail
: "$AVAILAROOM_TEST_DATABASE_URL"
db="$AVAILAROOM_TEST_DATABASE_URL"
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
node "$repo_dir/scripts/assert-disposable-db.mjs"
sql() { psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -qAt "$db" "$@"; }
# GitHub's Docker port forward is local from the client's perspective but
# inet_server_addr() is the container bridge address, not loopback.
safe=$(sql -c "select current_database()='availaroom_auth_test' and to_regclass('public.operations_revision') is not null")
[[ "$safe" == t ]] || { echo 'Refusing concurrency fixture outside local disposable DB' >&2; exit 1; }
work=$(mktemp -d)
pid1=""
pid2=""
cleanup() {
  if [[ -n "$pid1" ]]; then kill "$pid1" 2>/dev/null || true; fi
  if [[ -n "$pid2" ]]; then kill "$pid2" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

sql <<'SQL'
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active');
insert into public.buildings(id,campus_name,code,name)
values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','RACE','Race fixture');
insert into public.rooms(id,building_id,code,name,floor) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Overlap',1),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R2','Restriction',1),
 ('aaaaaaaa-0000-0000-0000-000000000003','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R3','Observations',1);
insert into public.reservations(id,room_id,requester_id,starts_at,ends_at,purpose) values
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',now()+interval '1 day',now()+interval '1 day 2 hours','Race A'),
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',now()+interval '1 day 1 hour',now()+interval '1 day 3 hours','Race B'),
 ('10000000-0000-4000-8000-000000000003','aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111',now()+interval '1 day',now()+interval '1 day 1 hour','Flag race');
commit;
SQL

prefix() {
  local actor="$1"
  printf "begin; set local statement_timeout='20s'; set local idle_in_transaction_session_timeout='20s'; set local role authenticated; select set_config('request.jwt.claims','{\"sub\":\"%s\",\"session_id\":\"%s\",\"aal\":\"aal2\",\"amr\":[{\"method\":\"totp\"}]}',true);" "$actor" "$actor"
}
wait_state() {
  local predicate="$1"
  for _ in $(seq 1 100); do
    if [[ "$(sql -c "select exists(select 1 from pg_stat_activity where $predicate)")" == t ]]; then return 0; fi
    sleep .1
  done
  echo "FAIL: expected connection state: $predicate" >&2
  cat "$work/first.log" "$work/second.log" >&2 || true
  return 1
}
race() {
  local label="$1" actor1="$2" query1="$3" actor2="$4" query2="$5" expected="$6" message="$7"
  local fifo="$work/commands"
  rm -f "$fifo"
  mkfifo "$fifo"
  exec 3<>"$fifo"
  PGAPPNAME=availaroom-race-first psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -qAt "$db" <"$fifo" >"$work/first.log" 2>&1 &
  pid1=$!
  printf '%s\n' "$(prefix "$actor1")" "$query1;" "set local application_name='availaroom-race-ready';" >&3
  # Server confirms the first write finished and its transaction holds locks.
  wait_state "application_name='availaroom-race-ready' and state='idle in transaction'"
  PGAPPNAME=availaroom-race-second psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -qAt "$db" \
    -c "$(prefix "$actor2") $query2; commit;" >"$work/second.log" 2>&1 &
  pid2=$!
  # Prove actual contention rather than merely starting two sequential jobs.
  wait_state "application_name='availaroom-race-second' and wait_event_type='Lock'"
  printf '%s\n' 'commit;' '\q' >&3
  exec 3>&-
  if ! wait "$pid1"; then cat "$work/first.log" >&2; return 1; fi
  pid1=""
  local rc=0
  wait "$pid2" || rc=$?
  pid2=""
  if [[ "$expected" == success ]]; then
    [[ "$rc" == 0 ]] || { cat "$work/second.log" >&2; return 1; }
    if [[ "$(tail -n 1 "$work/first.log")" != "$(tail -n 1 "$work/second.log")" ]]; then
      echo 'FAIL: same-key concurrent submissions returned different IDs' >&2; return 1
    fi
  else
    [[ "$rc" != 0 ]] && grep -F "$expected: $message" "$work/second.log" >/dev/null || {
      cat "$work/second.log" >&2; echo "FAIL: expected $expected $message" >&2; return 1;
    }
  fi
  echo "PASS: concurrent $label (observed lock contention)"
}
admin=44444444-4444-4444-4444-444444444444
security=33333333-3333-3333-3333-333333333333
student=11111111-1111-1111-1111-111111111111
room2=aaaaaaaa-0000-0000-0000-000000000002
room3=aaaaaaaa-0000-0000-0000-000000000003
approve() { printf "select public.set_reservation_status(id,'approved',updated_at) from public.reservations where id='%s'" "$1"; }
race 'overlapping approvals' "$admin" "$(approve 10000000-0000-4000-8000-000000000001)" "$admin" "$(approve 10000000-0000-4000-8000-000000000002)" 23P01 RESERVATION_CONFLICT
race 'flag versus approval' "$security" "select public.change_room_condition('$room2','flag',0,'Water leak')" "$admin" "$(approve 10000000-0000-4000-8000-000000000003)" 23514 ROOM_RESTRICTED
race 'same-version room observations' "$security" "select public.change_room_condition('$room3','vacant',0)" "$security" "select public.change_room_condition('$room3','occupied',0)" PT409 STALE_ROOM
request="select public.submit_room_request('$room3','20000000-0000-4000-8000-000000000001',date_trunc('day',now())+interval '2 days',date_trunc('day',now())+interval '2 days 1 hour','Course','Concurrent retry')"
race 'idempotent submission' "$student" "$request" "$student" "$request" success ''
sql <<'SQL'
do $$
begin
  if (select count(*) from public.reservations where status='approved')<>1
     or (select count(*) from public.room_busy_slots)<>1
     or (select count(*) from public.reservations where request_key='20000000-0000-4000-8000-000000000001')<>1
     or (select count(*) from public.room_work_queue)<>4
     or not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000002' and state='restricted' and version=1)
     or not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000003' and state='vacant' and version=1)
     or (select count(*) from private.room_action_events)<>2 then
    raise exception 'FAIL: committed state/projections after concurrent actions';
  end if;
end $$;
SQL
echo 'PASS: consistent committed reservations, occupancy, task projections and room conditions after races'

# New rooms for independent inventory-vs-reservation races. The prior
# assertions remain unchanged, and this DB is the guarded disposable DB.
sql <<'SQL'
insert into public.rooms(id,building_id,code,name,floor) values
 ('aaaaaaaa-0000-0000-0000-000000000004','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R4','Deactivate first',1),
 ('aaaaaaaa-0000-0000-0000-000000000005','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R5','Submit first',1);
SQL
room4=aaaaaaaa-0000-0000-0000-000000000004
room5=aaaaaaaa-0000-0000-0000-000000000005
race 'deactivation versus new request' "$admin" "select public.edit_room_inventory('$room4',0,'R4','Deactivate first',1,null,false)" "$student" "select public.submit_room_request('$room4','20000000-0000-4000-8000-000000000004',now()+interval '2 days',now()+interval '2 days 1 hour','Course','Race request')" 23514 ROOM_UNAVAILABLE
race 'new request versus deactivation' "$student" "select public.submit_room_request('$room5','20000000-0000-4000-8000-000000000005',now()+interval '2 days',now()+interval '2 days 1 hour','Course','Race request')" "$admin" "select public.edit_room_inventory('$room5',0,'R5','Submit first',1,null,false)" 23514 ROOM_HAS_RESERVATIONS
sql <<'SQL'
do $$ begin
  if not exists(select 1 from public.rooms where id='aaaaaaaa-0000-0000-0000-000000000004' and not active and inventory_version=1)
     or exists(select 1 from public.reservations where room_id='aaaaaaaa-0000-0000-0000-000000000004')
     or not exists(select 1 from public.rooms where id='aaaaaaaa-0000-0000-0000-000000000005' and active and inventory_version=0)
     or not exists(select 1 from public.reservations where room_id='aaaaaaaa-0000-0000-0000-000000000005' and status='pending') then raise exception 'FAIL: inventory/request race consistency'; end if;
end $$;
SQL
echo 'PASS: both inventory/request race orders preserve booking and active-state invariants'

# Academic conflict serialization uses the same reservation ledger.
sql <<'SQL'
insert into auth.users(id,email) values('22222222-2222-2222-2222-222222222222','instructor@example.invalid');
insert into public.memberships(user_id,role,status) values('22222222-2222-2222-2222-222222222222','instructor','active');
insert into public.rooms(id,building_id,code,name,floor) values
 ('aaaaaaaa-0000-0000-0000-000000000006','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R6','Academic race one',1),
 ('aaaaaaaa-0000-0000-0000-000000000007','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R7','Academic race two',1);
SQL
instructor=22222222-2222-2222-2222-222222222222
room6=aaaaaaaa-0000-0000-0000-000000000006
room7=aaaaaaaa-0000-0000-0000-000000000007
academic="select public.publish_academic_series('30000000-0000-4000-8000-000000000001','$instructor','$room6',date_trunc('day',now())+interval '3 days',date_trunc('day',now())+interval '3 days 1 hour','Course','Section',2)"
race 'academic series replay' "$admin" "$academic" "$admin" "$academic" success ''
race 'instructor overlap across rooms' "$admin" "select public.publish_academic_series('30000000-0000-4000-8000-000000000002','$instructor','$room7',date_trunc('day',now())+interval '4 days',date_trunc('day',now())+interval '4 days 1 hour','Course','Section',1)" "$admin" "select public.publish_academic_series('30000000-0000-4000-8000-000000000003','$instructor','$room6',date_trunc('day',now())+interval '4 days',date_trunc('day',now())+interval '4 days 1 hour','Course','Section',1)" 23P01 INSTRUCTOR_SCHEDULE_CONFLICT
sql <<'SQL'
do $$ begin
  if (select count(*) from public.reservations where academic_series_id='30000000-0000-4000-8000-000000000001' and status='approved')<>2
    or exists(select 1 from public.reservations where academic_series_id='30000000-0000-4000-8000-000000000003')
    or (select count(*) from public.reservations where academic_series_id='30000000-0000-4000-8000-000000000002' and status='approved')<>1 then raise exception 'FAIL: academic concurrent state'; end if;
end $$;
SQL
echo 'PASS: concurrent academic retry and cross-room instructor overlap'

# A proposal does not hold the destination. Competing approval and confirmed
# relocation use the same room lock/exclusion and cannot both commit.
sql <<'SQL'
insert into public.rooms(id,building_id,code,name,floor,capacity) values
 ('aaaaaaaa-0000-0000-0000-000000000008','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R8','Relocation source',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000009','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R9','Relocation destination',1,30);
insert into public.reservations(id,room_id,requester_id,starts_at,ends_at,purpose) values
 ('10000000-0000-4000-8000-000000000008','aaaaaaaa-0000-0000-0000-000000000008','11111111-1111-1111-1111-111111111111',date_trunc('day',now())+interval '6 days',date_trunc('day',now())+interval '6 days 1 hour','Move'),
 ('10000000-0000-4000-8000-000000000009','aaaaaaaa-0000-0000-0000-000000000009','11111111-1111-1111-1111-111111111111',date_trunc('day',now())+interval '6 days',date_trunc('day',now())+interval '6 days 1 hour','Competing approval');
SQL
sql -c "$(prefix "$admin") $(approve 10000000-0000-4000-8000-000000000008); commit;"
sql -c "$(prefix "$security") select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000008','flag',0,'Water leak'); commit;"
sql -c "$(prefix "$admin") select public.propose_room_relocation('40000000-0000-4000-8000-000000000008',id,updated_at,'aaaaaaaa-0000-0000-0000-000000000009',true) from public.reservations where id='10000000-0000-4000-8000-000000000008'; commit;"
race 'confirmed relocation versus approval' "$security" "select public.confirm_room_relocation('40000000-0000-4000-8000-000000000008',1,0,true,false)" "$admin" "$(approve 10000000-0000-4000-8000-000000000009)" 23P01 RESERVATION_CONFLICT
sql <<'SQL'
do $$ begin
  if not exists(select 1 from public.reservations where id='10000000-0000-4000-8000-000000000008' and room_id='aaaaaaaa-0000-0000-0000-000000000009' and status='approved')
     or not exists(select 1 from public.reservations where id='10000000-0000-4000-8000-000000000009' and status='pending')
     or not exists(select 1 from private.room_relocations where id='40000000-0000-4000-8000-000000000008' and status='completed') then raise exception 'FAIL: relocation race consistency'; end if;
end $$;
SQL
echo 'PASS: concurrent relocation and competing approval preserve one approved slot'

# Same announcement publication and overlapping read receipts must not duplicate.
announcement="select public.publish_announcement('50000000-0000-4000-8000-000000000001','all','Race notice','Fixture notice',false,2)"
race 'announcement publication replay' "$admin" "$announcement" "$admin" "$announcement" success ''
# Return the same constant after the call so the existing race helper checks
# successful idempotent outcomes (first insert count 1, second insert count 0).
receipt="select public.read_notifications(array['50000000-0000-4000-8000-000000000001']::uuid[]); select 'receipt-complete'"
race 'same-account notification receipt' "$student" "$receipt" "$student" "$receipt" success ''
sql <<'SQL'
do $$ begin
  if (select count(*) from private.notifications where id='50000000-0000-4000-8000-000000000001')<>1
    or (select count(*) from private.notification_receipts where notification_id='50000000-0000-4000-8000-000000000001')<>1 then
    raise exception 'FAIL: concurrent notification idempotency';
  end if;
end $$;
SQL
echo 'PASS: concurrent announcement and receipt idempotency'
