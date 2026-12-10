# Campus reference and operational room inventory

Source: owner-provided AvailaRoom.zip, original App.tsx campus buildings,
roof-anchor points, floor labels, isometric stack and floor-plan presentation.
The existing aerial image is byte-identical to the supplied reference
(SHA-256 d9b8c2132aa2c89739ae20cbf09dad4410b486eea831e7f9031105f222241b0e).
The original photos and map CSS are reused, without generating new campus imagery.

## Preserved campus reference

| Building | Reference code | Levels |
| --- | --- | --- |
| New Academic Building | NAB | 1–7 |
| Belmonte Hall | IC | 1–6 |
| Bautista Building | BAT | Underground, 1–8 |
| Administration Building | ADM | 1–4 |

The reference layer remains visible even when database inventory is empty.
The schematic is not an architectural, navigation, accessibility or
evacuation survey. The original fourth-floor outlines are retained; an
unregistered room outline is not an inventory row, is not actionable and
does not show a fabricated room code or status. The reference photo,
building floor selector, floor gallery, zoom, pan, search and card/plan
selection use the existing visual language.

## Live inventory and existing system behavior

- Only active rooms in the exact unique active registered building in
  San Bartolome Campus appear as operational room cards and selectable
  room shapes. The match uses the building name, not its arbitrary
  registry code. Ambiguous or missing matches show an empty state.
- Existing authorized administrator inventory creation, edit/deactivation,
  map-position verification and removal remain in the live workflow.
  No reference building or room is inserted automatically. Newly
  registered floors outside the original reference range are accessible
  in the floor selector.
- The original uploaded prototype's generated room lists, sample
  capacities, occupied/reserved statuses and fake class schedules are
  not imported. All actionable cards are the existing live
  OperationsContent renderer, including its existing role restrictions,
  request and condition actions, interval availability and stale/offline
  guards. The prototype fixture remains isolated for existing tests.
- The independent registered-location panel retains the database-backed
  verified pins, admin verification and other campus inventory. The
  original reference anchors are visibly labeled as reference, never
  automatically marked verified.
- No database migrations, seed, deletion or production data modifications
  are part of this restoration.

## Staging sample cleanup

The staging inventory observed during the implementation included an
actual registered Bautista Building (code IK) and IK604 Digital
Laboratory, and a fictional TEST-A / TEST-102 classroom. TEST-102 has
an approved upcoming or active reservation. Do not delete it or bypass
existing cancellation/release/inventory guards. After an authorized
operator resolves that test booking through the normal workflow,
deactivate the fictional room in Room inventory; retain audit history.
Do not treat the IK604 record as fictional merely because it was entered
during staging testing. The owner should verify its official details
and authorization before production use.

## Verification

Unit tests cover the four anchors, floor counts, empty state, exact
matching, ambiguity, deactivated rooms and additional registered floors.
The disposable two-account browser suite checks reference pins with
empty inventory, underground floor navigation, actual admin-created
rooms appearing in the plan, room selection and the existing request
button populating the correct room. No hosted acceptance is implied.
