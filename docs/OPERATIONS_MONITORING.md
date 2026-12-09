# Operational monitoring and incident response

Local reliability, privacy-safe diagnostics and a manual read-only frontend
probe. Not a deployed monitoring service or permission to deploy.

## Dashboard recovery

Pre-disconnect snapshot responses and errors are discarded by a network
generation check. Reconnect requires a fresh authoritative snapshot before
writes unlock. Mutations are never automatically retried. A failed live
subscription falls back to periodic polling. Logout clears data and counters
even if subscription cleanup throws.

Connection diagnostics are shown during polling, offline, stale or error
states. They contain only allowlisted aggregate session counters, local
snapshot age/duration, sync status and recovery category; no raw error text,
URLs, tokens, account or room IDs, or records. Nothing is uploaded or persisted.
Users may share these counters with authorized campus support. These are local
observations, not a service-wide availability measurement.

## Staging frontend probe

After the approved staging host is deployed, independently verify its exact
canonical HTTPS root origin (trailing slash), distinct from production.
Create a separate GitHub environment named staging-monitoring, restricted to
main with reviewer protection. Set its environment variable
AVAILAROOM_MONITOR_APP_URL to that approved staging URL. No credentials or
secrets belong here. Dispatch Staging frontend health from main. The probe
makes at most four bounded GETs, omits credentials and refuses redirects.
It checks root and auth callback HTML for the React root, noindex and
the same local JS entry, checks robots.txt and the entry's MIME type.
It reports fixed check categories, elapsed milliseconds and byte counts,
never raw responses. A failure is nonzero. Only a trusted operator may
configure the target; do not use an arbitrary user-supplied URL.

An access gate returning 401/403 or redirecting is an expected blocked probe,
not proof of downtime. Do not weaken access controls. Use an authorized
internal runner or separately reviewed authenticated synthetic check once
hosting and access controls are selected. Static liveness does not establish
React execution, Auth, data API, Realtime or end-to-end uptime. Tests use
synthetic responses, not the hosted site. Recurring monitoring requires
approved cadence, alert owner, retention, escalation, costs and a tested
failure/recovery drill. No schedule is enabled by this change.

## Incident triage

- Privacy/security incident: pause affected rollout, restrict access via
  authorized operators, preserve sanitized evidence, escalate to campus
  security/data owner. Never weaken RLS or expose private tables.
- Availability: distinguish access gate, static hosting, auth, API/Realtime
  and local connectivity; verify using an authorized independent client.
- Ambiguous mutation: reconcile authoritative records and request keys
  before retrying. Do not assume timeout means no commit.
- Record UTC/PHT time, candidate SHA, environment, impact, safe categories,
  actions, operator, recovery evidence and follow-up. Do not include tokens,
  passwords, student records or raw logs.
- Confirm fresh scoped snapshots and role permissions before closing an
  incident. Production changes/restores require separate authorization.
