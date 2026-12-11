# Security policy

## Supported source and scope

Security fixes are reviewed against the current `main` branch of AvailaRoom. A historical commit or a successful CI run does not by itself establish that a hosted deployment is current or safe.

## Reporting a vulnerability

Please report suspected vulnerabilities privately. Use [Report a vulnerability](https://github.com/Kanechiii/availaroom/security/advisories/new) if private vulnerability reporting is available. If that option is unavailable, contact the repository owner through an established private channel and request a confidential reporting method. Do not publish vulnerability details in public issues or pull requests.

Include the affected component or version, a description of the issue and its impact, and minimal reproduction information using an isolated environment and fictional records. Remove credentials, tokens, private URLs and personal or institutional data from all evidence. Do not attempt to access other users' accounts or records, bypass deployment protection, disrupt services, or test against a hosted environment without permission.

## Handling and verification

Reported issues should be triaged privately. Changes require review and successful automated checks on the exact revision. Test authentication and authorization changes in disposable or explicitly authorized test environments before any hosted rollout. Keep credentials in protected settings and verify rollback compatibility before release.

If a credential is exposed, revoke or rotate it promptly; removing it from the current working tree is not sufficient. Notify the repository owner through a private channel.
