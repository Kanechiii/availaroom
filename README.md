# AvailaRoom

<p align="center">
  <strong>Find rooms. Plan reservations. Coordinate campus spaces.</strong>
</p>
<p align="center">
  Campus room availability and reservation management for Quezon City University.
</p>
<p align="center">
  <a href="https://availaroom.vercel.app/"><img alt="Open AvailaRoom" src="https://img.shields.io/badge/Open-AvailaRoom-0D766E?style=for-the-badge&logo=vercel&logoColor=white"></a>
  <a href="https://github.com/Kanechiii/availaroom/actions/workflows/pre-release-ci.yml"><img alt="View pre-release CI runs" src="https://img.shields.io/badge/View-CI%20checks-475569?style=for-the-badge&logo=githubactions&logoColor=white"></a>
</p>

[![Main branch CI](https://github.com/Kanechiii/availaroom/actions/workflows/pre-release-ci.yml/badge.svg?branch=main&event=push)](https://github.com/Kanechiii/availaroom/actions/workflows/pre-release-ci.yml?query=branch%3Amain+event%3Apush)
[![Multi-account integration — pull requests](https://github.com/Kanechiii/availaroom/actions/workflows/multi-account-integration.yml/badge.svg?event=pull_request)](https://github.com/Kanechiii/availaroom/actions/workflows/multi-account-integration.yml?query=event%3Apull_request)

[![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](package.json)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-0891B2?logo=tailwindcss&logoColor=white)](package.json)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-167D55?logo=supabase&logoColor=white)](supabase/migrations)
[![Node.js](https://img.shields.io/badge/Node.js-22-3C873A?logo=nodedotjs&logoColor=white)](.mise.toml)
[![pnpm](https://img.shields.io/badge/pnpm-10.34.3-C17D0D?logo=pnpm&logoColor=white)](.mise.toml)

CI badges report their selected workflow runs, not current hosted availability or production release approval. The technology badges link to repository configuration.

AvailaRoom connects students, instructors, security personnel, and administrators through a shared campus directory, verified room observations, and a conflict-checked booking system. Access requires an approved account. Hosted availability and identity-provider settings are managed separately from the source code.

## Contents

**Explore:** [Features and roles](#what-the-application-does) · [Architecture](#system-architecture) · [Authentication](#authentication-and-access) · [Room discovery](#room-discovery-and-availability) · [Reservations](#reservation-workflow)

**Develop:** [Local development](#local-development) · [Repository structure](#repository-structure) · [Testing](#testing) · [Release workflow](#release-workflow)

---

## What the application does

| Role | Responsibilities |
| --- | --- |
| Student | Browse the campus map and room availability, request reservations, track decisions, cancel eligible future bookings, and propose early release. |
| Instructor | Request academic bookings, view assigned class occurrences, confirm current sessions, and propose early release. |
| Security | Inspect physical room conditions, flag safety issues, confirm vacancy and release, and verify relocation proposals. |
| Administrator | Manage building and room inventory, approve or reject reservations, publish academic schedules and announcements, clear resolved safety restrictions, coordinate relocations, and generate reports. |

All roles receive scoped information and relevant notifications.

> [!NOTE]
> Room condition and reservation availability are distinct: a vacant room can still have a future booking, and an approved reservation does not prove physical occupancy.

## System architecture

```mermaid
flowchart TD
    U["Students, instructors, security and administrators"] --> UI["React and TypeScript application"]
    UI --> A["Auth controller"]
    UI --> O["Role-specific operations store"]
    A --> SA["Supabase Auth"]
    O --> G["Authenticated Supabase gateway"]
    G --> P["PostgREST RPCs and permitted inventory writes"]
    P --> DB["PostgreSQL: policies, constraints and records"]
    DB --> RT["Realtime revision notifications"]
    RT --> O
    O -->|Fetch current snapshot| G
    V["Vercel static hosting"] --> UI
```

**Technology stack:** React 19, TypeScript, Vite, Tailwind CSS, GSAP, Supabase Auth, PostgreSQL, Supabase Realtime, Vercel, and GitHub Actions.

The browser uses one authenticated Supabase client with a publishable key. The database enforces authorization independently of the interface through role checks, row-level security, and constraints. Realtime revision events trigger a fresh `operations_snapshot` request rather than distributing private reservation payloads. The [operations store](src/operations/store.ts) also refreshes periodically and after successful writes.

## Authentication and access

```mermaid
flowchart TD
    H["Campus landing page"] --> C{"Existing verified session?"}
    C -->|Yes| V["Recheck identity and assigned membership"]
    C -->|No| S["Password, Google, Microsoft or registered passkey"]
    S --> V
    V --> M{"Active approved membership?"}
    M -->|No| X["Access pending or suspended"]
    M -->|Yes| T{"Verified TOTP session?"}
    T -->|No| F["Enroll or verify authenticator code"]
    F --> V
    T -->|Yes| D["Assigned role dashboard"]
    D -->|Refresh or reconnect| V
    D -->|Sign out| H
```

- Every role requires a confirmed identity, active membership, and a server-verified TOTP session. Passkeys and OAuth are first-factor sign-in options, not MFA bypasses; their hosted provider configuration must be enabled separately.
- Fresh visits open Home. A valid verified session can resume its assigned dashboard without signing out; dashboard refresh retains the verified view. Explicit logout ends the session.
- Temporary offline operation preserves the last known view while disabling writes. Reconnection triggers access and snapshot revalidation; stale or failed data must be refreshed before changes can be made.

See [`src/auth`](src/auth) and the [database migrations](supabase/migrations) for the actual access controls.

## Room discovery and availability

Explore verified building pins or the campus directory, select a floor, and filter registered rooms by search, building, capacity and requested time. A building without a verified pin remains accessible through the directory. Campus map anchors locate buildings; they are not walking or evacuation directions.

```mermaid
flowchart TD
    START["Choose a room and future time in Philippine time"] --> FRESH{"Fresh data, valid time and active inventory?"}
    FRESH -->|No| UNKNOWN["Availability unconfirmed"]
    FRESH -->|Yes| COND{"Room condition recorded?"}
    COND -->|No| UNKNOWN
    COND -->|Yes| SAFE{"Safety restriction?"}
    SAFE -->|Yes| BLOCK["Unavailable: safety restriction"]
    SAFE -->|No| BUSY{"Approved booking overlaps?"}
    BUSY -->|Yes| OVERLAP["Approved booking overlaps"]
    BUSY -->|No| CLEAR["No approved conflict"]
    CLEAR --> REQUEST["Student or instructor may submit for review"]
```

| Availability result | Meaning |
| --- | --- |
| No approved conflict | A request may be submitted; this is not a guaranteed booking or proof of physical vacancy. |
| Approved booking overlaps | Choose a different time or room. |
| Safety restriction | The room is unavailable until an administrator clears the restriction; clearance does not confirm vacancy. |
| Availability unconfirmed | Refresh records or correct the selected time before submitting. |

Availability checks use Asia/Manila time. Physical room observations expire after 15 minutes; the operations store disables writes when its snapshot is stale (over 45 seconds). See [availability rules](src/operations/availability.ts), [campus map](src/operations/CampusMap.tsx), and [operations store](src/operations/store.ts).

## Reservation workflow

```mermaid
flowchart TD
    R["Student or instructor selects room and time"] --> Q["Submit request"]
    Q --> P["Pending request"]
    P --> A{"Administrator decision"}
    A -->|Reject| N["Rejected"]
    A -->|Approve| C{"Server checks permissions, versions, room and conflicts"}
    C -->|Blocked| P
    C -->|Valid| B["Approved booking"]
    P -->|Eligible owner or administrator cancellation| K["Cancelled"]
    B -->|Eligible future cancellation| K
    B -->|Booking period ends| E["Time slot ends"]
    B -->|Owner proposes release during active booking| L["Release requested"]
    L --> S{"Security verifies physical vacancy"}
    S -->|Confirmed| F["Remaining reserved interval released"]
    S -->|Not confirmed| L
```

Pending requests do not reserve a room. Approval is protected against conflicting bookings at the database level. Academic schedules use the same reservation ledger, while class confirmation does not certify physical occupancy. When a room is safety restricted, an administrator can propose an alternative assignment and security must verify it before the relocation is completed.

The [operations gateway](src/operations/gateway.ts) routes changes to database functions, including `submit_room_request`, `set_reservation_status`, `propose_room_release`, `confirm_room_release`, and the academic and relocation functions.

## Local development

### Prerequisites

Node.js 22, pnpm 10.34.3, Git and Git LFS. Use the committed lockfile.

```sh
git clone https://github.com/Kanechiii/availaroom.git
cd availaroom
git lfs pull
pnpm install --frozen-lockfile
```

Copy [`.env.example`](.env.example) to `.env.local`, then configure an authorized development backend.

> [!WARNING]
> Never put a service-role key, database password, OAuth secret or other private credential in a `VITE_*` variable.

| Public configuration | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project HTTPS URL. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public client key beginning with `sb_publishable_`. |
| `VITE_APP_URL` | Exact application origin and base URL; local default in the example is `http://localhost:8443/`. |

```sh
pnpm run dev --host localhost
```

Open <http://localhost:8443/>. The configured application URL must match the browser origin. Configure the corresponding callback URL in Supabase for sign-in and recovery; an unconfigured gateway does not supply fictional room records.

<details>
<summary><strong>Troubleshooting local setup and access</strong></summary>

| Symptom | What to check |
| --- | --- |
| Dependency installation fails | Use the Node and pnpm versions in [`.mise.toml`](.mise.toml) and install with the committed lockfile. |
| Build assets are missing | Run `git lfs pull` and confirm the repository's LFS files are present. |
| Sign-in or recovery redirects fail | Check `VITE_APP_URL`, the browser origin, and the exact authorized callback and recovery URLs. |
| Dashboard access is pending | Confirm the account has an approved, active role membership and complete TOTP verification. |
| Room information is stale or unavailable | Reconnect, refresh the scoped snapshot and resolve the reported error before submitting changes. Do not replace missing data with fixtures. |

See the [auth configuration](src/auth/config.ts) and [operations error handling](src/operations/errors.ts).

</details>

## Repository structure

| Location | Responsibility |
| --- | --- |
| [`src/App.tsx`](src/App.tsx) | Landing page, sign-in and application navigation. |
| [`src/auth/`](src/auth) | Auth configuration, verified session state, authenticator and account security. |
| [`src/operations/`](src/operations) | Campus map, room directory, booking operations, schedules, relocations, notifications and reports. |
| [`supabase/migrations/`](supabase/migrations) | Versioned PostgreSQL schema, row-level security, constraints and database functions. |
| [`reference/campus-reference.json`](reference/campus-reference.json) | Physical campus reference and verified map anchors. |
| [`tests/`](tests) and [`scripts/`](scripts) | Unit tests, database checks, browser tests and release verification. |
| [`.github/workflows/`](.github/workflows) | Automated CI, integration tests and reviewed release packaging. |

The campus reference is not a live availability feed. Verify the physical inventory and room capacities with the campus data owner; unknown capacities remain null. Preserve verified map anchors.

## Testing

```sh
pnpm run typecheck
pnpm test
pnpm run build
pnpm run test:responsive
```

The responsive audit uses Chrome and ChromeDriver with an isolated loopback Vite server. [Multi-account integration](.github/workflows/multi-account-integration.yml) runs real Auth, TOTP, role-scoped operations and Realtime tests against disposable local Supabase, including independent Playwright browser sessions.

> [!CAUTION]
> Never run disposable reset or seed operations against hosted data.

<details>
<summary><strong>Developer command reference and automated checks</strong></summary>

| Command or workflow | Purpose |
| --- | --- |
| `pnpm run dev` | Run the Vite development server. |
| `pnpm run typecheck` | Verify TypeScript types without emitting files. |
| `pnpm test` | Run the Vitest suite. |
| `pnpm run build` | Compile a production frontend build. |
| `pnpm run preview` | Serve the compiled build locally. |
| `pnpm run test:responsive` | Check dashboard layouts and interactions in the isolated browser audit. |
| `pnpm audit --audit-level moderate` | Check production and development dependencies at the CI audit threshold. |
| [Pre-release CI](.github/workflows/pre-release-ci.yml) | Verify builds, browser behavior, database access policies, dependencies and security scans. |
| [Multi-account integration](.github/workflows/multi-account-integration.yml) | Exercise independent sessions, scoped operations, Realtime and browser rounds. |

See [package scripts](package.json) for the maintained command definitions and [Actions](https://github.com/Kanechiii/availaroom/actions) for execution results.

</details>

## Release workflow

```mermaid
flowchart TD
    PR["Reviewed pull request"] --> CI["CI and integration checks"]
    CI -->|All required checks pass| MAIN["Merge to main"]
    MAIN --> POST{"Exact main commit passes push CI?"}
    POST -->|No| FIX["Correct failure and recheck"]
    FIX --> PR
    POST -->|Yes| PKG["Protected frontend packaging workflow"]
    PKG --> HASH["Verify migration digest, artifact manifest and file hashes"]
    HASH --> CAND["Stage prebuilt Vercel production candidate"]
    CAND --> REVIEW["Verify assets, routing, auth configuration and protection"]
    REVIEW -->|Approved| PROMOTE["Promote to availaroom.vercel.app"]
    PROMOTE --> ACCEPT["Authenticated acceptance and rollback readiness"]
```

The [frontend package workflow](.github/workflows/staging-frontend-package.yml) is manually dispatched on `main`. Use `app_origin: primary` for `https://availaroom.vercel.app/` or `staging` for the protected fallback. Supply the exact reviewed commit (`approved_sha`) and the approved migration digest (`approved_migration_digest`). The workflow builds and verifies a static artifact; it does not automatically deploy it.

Verify the downloaded artifact digest and manifest using [`scripts/staging-artifact.mjs`](scripts/staging-artifact.mjs), replacing the placeholders with the extracted package directory and reviewed commit SHA:

```sh
node scripts/staging-artifact.mjs verify <extracted-package> <approved-sha>
```

Prepare only the verified site files and routing configuration for the intended Vercel project. Stage a prebuilt production deployment without assigning the domain, verify its routing and assets, then promote the exact candidate. Verify authenticated workflows on the canonical domain after promotion; the application's auth configuration rejects mismatched origins.

Keep secrets in protected environments. Verify the Supabase Site URL, exact callback and recovery URLs, OAuth providers, SMTP, passkey relying party and MFA configuration. Keep deployment protection enabled until release is authorized. Preserve a compatible rollback deployment and do not modify applied migrations or repair the hosted migration ledger without reconciliation and authorization.

The [hosted acceptance runner](tests/playwright/hosted-acceptance.mjs) must be reviewed and pinned to the actual candidate's commit, origin and asset before use. Keep real user data out of fixtures. For historical operator procedures, consult the [reviewed documentation archive](https://github.com/Kanechiii/availaroom/tree/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs); reconcile old configuration and evidence with the current release.


<details>
<summary><strong>Release review checklist</strong></summary>

Use this as a review reference, not as evidence of completion.

- [ ] Required CI and integration checks passed on the reviewed revision.
- [ ] The exact merged commit passed push CI.
- [ ] The approved migration digest and frontend package manifest match.
- [ ] Candidate routing, assets and deployment protection have been reviewed.
- [ ] Promotion has been authorized for the intended origin.
- [ ] Authenticated acceptance checks passed and a compatible rollback is available.

</details>

---

[Back to contents](#contents) · [Open AvailaRoom](https://availaroom.vercel.app/) · [View CI runs](https://github.com/Kanechiii/availaroom/actions) · [Review pull requests](https://github.com/Kanechiii/availaroom/pulls)
