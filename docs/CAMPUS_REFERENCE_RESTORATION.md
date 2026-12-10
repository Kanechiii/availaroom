# QCU campus reference restoration

The owner designated the previously supplied AvailaRoom ZIP as the initial San Bartolome campus reference and explicitly selected LAB 604 instead of IK604 Digital Laboratory.

## Staging data

The one-time guarded maintenance transaction in `scripts/maintenance/restore-staging-campus-reference.sql` succeeded on isolated Supabase staging (project ref `rtljrgqwszfaoooawtld`). It is not a migration, seed or repeatable deployment step. Its exact prior-state assertions must not be weakened or replayed. No production database was touched.

Read-back verified four active buildings with their original aerial anchors, 86 active rooms (NAB 30, IC 22, BAT 25, ADM 9), and unknown room conditions for all 86. LAB 604 is active on Bautista floor 6. IK604 and TEST-102 are inactive, the fictional building is inactive, the explicitly identified future test booking was cancelled, and there are no remaining busy slots. The retired records and audit history are preserved. The operations revision advanced to 192.

## Interface behavior

- The restored campus view uses the existing aerial image and **database-verified** anchors only. Every authorized role can browse the same active buildings/rooms; only administrators can edit anchors. No static room availability or class data is imported.
- The original physical floor levels in `docs/campus-reference.json` supply display-only building context (including underground and floors with no bookable rooms). Floor navigation also incorporates actual active room floors from the database, including subsequent registrations. A floor without active rooms has an empty state, not invented rooms. Non-reservable facilities remain documented reference information.
- Instructor class cards show live course, assigned room, building, floor, occurrence, status, time and observation data. Confirm session and Propose release use the existing eligibility predicates, confirmation dialog and database commands. Locate on map selects the real assigned room's building and floor. Proceed to class/turnover is not reintroduced because it has no current supported workflow.
- Existing administrator room registration, editing and deactivation remain unchanged. Reservation approval, MFA, access authorization and physical room verification are not removed.
- Unknown/simulated capacities are left null, not fabricated. Legacy generated labels and floor counts are owner-selected initial inventory, not independent physical survey results. Confirm physical inventory, capacities, shared auditorium and any facilities before production. Historical fixture names may remain in administrator-only audit/inactive inventory records.

## Verification

The existing unit and browser suites cover actual floor filtering, verified pin boundaries, role-restricted editing, map-to-booking, classroom confirmation/release, and relocation. Added tests cover reference floor levels, new active floors, inactive/missing room exclusion, and instructor Locate on map without changing authorization. CI runs against isolated fixtures and does not replay the hosted maintenance transaction. The actual hosted app still requires authenticated acceptance and a reviewed staging frontend deployment; the earlier hosted acceptance runner's exact candidate/baseline pin must be updated after the next approved deployment.
