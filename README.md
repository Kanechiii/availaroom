<h1 align="center">AvailaRoom</h1>

<p align="center">
  <strong>Find rooms. Plan reservations. Coordinate campus spaces.</strong>
</p>
<p align="center">
  An independent academic project exploring campus room availability and reservation management in the context of Quezon City University.
</p>

<p align="center">
  <a href="https://availaroom.vercel.app/"><img alt="Open AvailaRoom — Vercel deployment" src="https://img.shields.io/badge/Live%20Deployment-AvailaRoom-0D766E?style=for-the-badge&amp;logo=vercel&amp;logoColor=white"></a>
  <a href="https://github.com/Kanechiii/availaroom"><img alt="View AvailaRoom source code on GitHub" src="https://img.shields.io/badge/Source%20Code-GitHub-475569?style=for-the-badge&amp;logo=github&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="package.json"><img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&amp;logoColor=white"></a>
  <a href="package.json"><img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&amp;logoColor=white"></a>
  <a href="package.json"><img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&amp;logoColor=white"></a>
  <a href="package.json"><img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind_CSS-4-0891B2?logo=tailwindcss&amp;logoColor=white"></a>
  <a href="supabase/migrations"><img alt="Supabase and PostgreSQL" src="https://img.shields.io/badge/Supabase-PostgreSQL-167D55?logo=supabase&amp;logoColor=white"></a>
  <a href=".mise.toml"><img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-3C873A?logo=nodedotjs&amp;logoColor=white"></a>
  <a href=".mise.toml"><img alt="pnpm 10.34.3" src="https://img.shields.io/badge/pnpm-10.34.3-C17D0D?logo=pnpm&amp;logoColor=white"></a>
</p>

<p align="center">
  <sub>Educational project · Independent of university operations · <a href="#disclaimer">Read the disclaimer</a></sub>
</p>

---

AvailaRoom connects students, instructors, security personnel, and administrators within a shared campus directory, recorded room observations, and a conflict-checked booking system. Access requires an account approved within the application; it does not confer university authorization. Hosted availability and identity-provider settings are managed separately from the source code.

## Contents

<table align="center">
  <thead>
    <tr>
      <th scope="col">Category</th>
      <th scope="col">Section</th>
      <th scope="col">Description</th>
    </tr>
  </thead>
  <tbody>
  <tr>
    <td><strong>Overview</strong></td>
    <td><a href="#what-the-application-does">Features and roles</a></td>
    <td>User responsibilities and core features</td>
  </tr>
  <tr>
    <td><strong>System design</strong></td>
    <td><a href="#system-architecture">System architecture</a></td>
    <td>Frontend, backend and data flow</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#authentication-and-access">Authentication and access</a></td>
    <td>Identity, membership and MFA</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#room-discovery-and-availability">Room discovery and availability</a></td>
    <td>Campus map, room filters and availability rules</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#reservation-workflow">Reservation workflow</a></td>
    <td>Requests, decisions and early release</td>
  </tr>
  <tr>
    <td><strong>Development</strong></td>
    <td><a href="#local-development">Local development</a></td>
    <td>Prerequisites, configuration and setup</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#repository-structure">Repository structure</a></td>
    <td>Source code and database migrations</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#testing">Testing</a></td>
    <td>Local checks and automated verification</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#release-workflow">Release workflow</a></td>
    <td>Review, packaging and deployment</td>
  </tr>
  <tr>
    <td><strong>Project information</strong></td>
    <td><a href="#contributors">Contributors</a></td>
    <td>Credits and contribution history</td>
  </tr>
  <tr>
    <td></td>
    <td><a href="#disclaimer">Disclaimer</a></td>
    <td>Academic purpose and institutional independence</td>
  </tr>
  </tbody>
</table>

<p align="center">
  <sub>Select a section to jump to it. Expand the diagram panels to explore individual workflows.</sub>
</p>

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

<details>
<summary><strong>01 · System architecture — view diagram</strong></summary>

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

</details>

**Technology stack:** React 19, TypeScript, Vite, Tailwind CSS, GSAP, Supabase Auth, PostgreSQL, Supabase Realtime, Vercel, and GitHub Actions.

The browser uses one authenticated Supabase client with a publishable key. The database enforces authorization independently of the interface through role checks, row-level security, and constraints. Realtime revision events trigger a fresh `operations_snapshot` request rather than distributing private reservation payloads. The [operations store](src/operations/store.ts) also refreshes periodically and after successful writes.

## Authentication and access

<details>
<summary><strong>02 · Authentication and access — view diagram</strong></summary>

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

</details>

- Every role requires a confirmed identity, active membership, and a server-verified TOTP session. Passkeys and OAuth are first-factor sign-in options, not MFA bypasses; their hosted provider configuration must be enabled separately.
- Fresh visits open Home. A valid verified session can resume its assigned dashboard without signing out; dashboard refresh retains the verified view. Explicit logout ends the session.
- Temporary offline operation preserves the last known view while disabling writes. Reconnection triggers access and snapshot revalidation; stale or failed data must be refreshed before changes can be made.

See [`src/auth`](src/auth) and the [database migrations](supabase/migrations) for the actual access controls.

## Room discovery and availability

Explore verified building pins or the campus directory, select a floor, and filter registered rooms by search, building, capacity and requested time. A building without a verified pin remains accessible through the directory. Campus map anchors locate buildings; they are not walking or evacuation directions.

<details>
<summary><strong>03 · Room discovery and availability — view diagram</strong></summary>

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

</details>

| Availability result | Meaning |
| --- | --- |
| No approved conflict | A request may be submitted; this is not a guaranteed booking or proof of physical vacancy. |
| Approved booking overlaps | Choose a different time or room. |
| Safety restriction | The room is unavailable until an administrator clears the restriction; clearance does not confirm vacancy. |
| Availability unconfirmed | Refresh records or correct the selected time before submitting. |

Availability checks use Asia/Manila time. Physical room observations expire after 15 minutes; the operations store disables writes when its snapshot is stale (over 45 seconds). See [availability rules](src/operations/availability.ts), [campus map](src/operations/CampusMap.tsx), and [operations store](src/operations/store.ts).

## Reservation workflow

<details>
<summary><strong>04 · Reservation workflow — view diagram</strong></summary>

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

</details>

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

The campus reference is not an official university inventory or a live availability feed. Any real-world use would require independent verification with authorized university personnel; unknown capacities remain null. Preserve verified map anchors.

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

<details>
<summary><strong>05 · Release workflow — view diagram</strong></summary>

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

</details>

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

<p align="center">
  <a href="#contents">Back to contents</a> ·
  <a href="https://availaroom.vercel.app/">Live deployment</a> ·
  <a href="https://github.com/Kanechiii/availaroom/pulls">Pull requests</a>
</p>

## Contributors

<p align="center">
  <a href="https://github.com/Kanechiii"><img src="https://avatars.githubusercontent.com/u/227350475?v=4" alt="Kanechiii's GitHub profile picture" width="112" height="112"></a>
</p>
<p align="center">
  <strong><a href="https://github.com/Kanechiii">Kanechiii</a></strong><br>
  <sub>Repository owner</sub>
</p>
<p align="center">
  <a href="https://github.com/Kanechiii"><img alt="View Kanechiii's GitHub profile" src="https://img.shields.io/badge/GitHub-Profile-475569?style=flat-square&amp;logo=github&amp;logoColor=white"></a>
  <a href="https://github.com/Kanechiii/availaroom/graphs/contributors"><img alt="View repository contribution history" src="https://img.shields.io/badge/Repository-Contributors-0D766E?style=flat-square&amp;logo=github&amp;logoColor=white"></a>
</p>

Thank you to everyone who contributed to the project's development, research, design, testing, documentation and feedback. The project also builds on the work of the open-source communities behind its technology stack.

---

## Disclaimer

> [!IMPORTANT]
> **Educational purpose and institutional independence.** AvailaRoom was developed independently in partial fulfillment of academic project requirements. It is intended for educational exploration and evaluation, not as an official operational system of Quezon City University (QCU). The project is not an official university service and does not represent university approval, endorsement, sponsorship or authorization.

- **Data accuracy:** Room inventories, capacities, schedules, availability, reservations, campus maps and other records in the application must not be treated as official university data. Information may be illustrative, incomplete, outdated or unverified.
- **Operational use:** An approval, booking or room status recorded within AvailaRoom does not constitute an official room reservation or permission to access university facilities. Consult authorized university personnel and official channels for actual campus schedules, room assignments and safety instructions.
- **Privacy and responsible use:** Do not submit confidential institutional information, sensitive personal data or real student records without appropriate authorization. The application should not replace official institutional procedures.
- **Names and assets:** References to Quezon City University and its campus identify the project's academic context only. Institutional names, logos and third-party assets remain subject to their respective owners' rights; their inclusion does not imply endorsement.

<p align="center">
  <sub>AvailaRoom · Independently developed for academic purposes</sub>
</p>
