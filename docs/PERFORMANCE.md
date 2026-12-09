# Performance and scalability validation

This change keeps the existing authoritative, role-scoped snapshot contract
and database migration history unchanged. It does not claim production capacity.

## Realtime request coalescing

Each mounted operations store uses one fixed 150 ms invalidation window.
The first Realtime change schedules an authoritative snapshot; additional
events within that window share the request. The deadline is never extended
by new events. An in-flight snapshot remains single-flight, with a dirty
flag allowing a follow-up fetch if needed. Explicit refresh, focus,
reconnect and post-mutation refresh bypass the timer. Going offline,
unmounting or changing account cancels pending invalidations. No optimistic
writes, authorization changes, snapshot truncation or shared account cache
are introduced. Server-side permissions and stale-version checks remain
authoritative.

Deterministic timer regression tests measure request counts for spaced
bursts, manual/post-write flush and account/network cleanup.

## Disposable API load smoke

The existing SQL smoke uses 200 rooms and 2,000 requests. In the real local
multi-account integration suite, the additional volume phase builds 200
rooms total and adds 2,000 pending requests across three fictional owners
after the original concurrent-approval/Realtime/privacy checks. Trusted
fixture insertion is permitted only inside the disposable guarded stack.
All measured reads use real public-key Auth/TOTP sessions.

After one warm-up per active account, measure ten rounds of five
concurrent independent sessions (50 successful snapshot requests).
Measure end-to-end SDK request latency with a monotonic clock, parsed JSON
UTF-8 size (not compressed wire bytes), nearest-rank p50/p95, maximum and
wall-clock aggregate throughput. Check every response's exact reservation
ID scope, room/condition counts, staff task count/redaction and notification
limit. A 5 MiB per-response and 10-second p95 smoke ceiling is deliberately
broad; the existing 15-second fetch timeout also remains in force.
The test is a regression gate, not a user-facing SLO. Record the actual
CI job, commit, fixture size and emitted measurements. Do not infer a
before/after speedup from the load run without comparable baseline evidence.

## Hosted capacity acceptance still required

Once the authorized staging deployment is complete, define representative
concurrency and latency targets with the campus owner. Measure peak booking
traffic, competing writes and revision-row contention, latency percentiles,
network transfer size, error rate, Realtime reconnect, browser render time,
database query plans and indexes. Use fictional users and bounded test
traffic, with no production load. Review actual plans before proposing
index changes, pagination or snapshot contract changes. Full snapshot
payloads still grow with visible reservation volume; a later scoped/paged
API design must preserve role privacy, availability and decision correctness.
