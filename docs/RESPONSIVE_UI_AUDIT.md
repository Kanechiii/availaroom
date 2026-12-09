# Responsive dashboard audit

The campus map toolbar retains the full university name and campus subtitle. The redundant sidebar campus card, demo labels and sign-in footer statement are removed. Only the centered rounded sign-in help control remains below the divider; it fills the available width on narrow screens. The privacy and access-policy controls are temporarily removed from the login page. The request form's ordinary description still accurately states that requests are not sent or saved yet; persistence remains a separate backend integration task.

Run `npm run test:responsive` after installing dependencies and a compatible Chrome/ChromeDriver (ChromeDriver on PATH). Optional environment variables: CHROME_BINARY, CHROMEDRIVER_PATH. The test starts its own Vite instance on loopback port 4181 and ChromeDriver on port 9517. Stop anything using those ports first.

The test renders the actual application and CSS with a fictional signed-in UI context through a separate Vite configuration that is only used by the test. It never uses live credentials, external OAuth, production database data, or an application authentication override. Normal dev/build behavior is unchanged.

Sizes: 1440x900, 1024x768, 820x1180, 768x1024, 390x844, and 320x568. Checks include horizontal page overflow, intersecting header and heading controls, campus labels and map controls, long account names, profile menu bounds and keyboard dismissal, sidebar opening/closing, 44px mobile targets, dark mode, and request dialog bounds. CI runs this test on pull requests. The scope is the shared dashboard shell and default student dashboard; other roles, individual floor plans, real OAuth and physical devices require additional checks.

## Security: CodeQL alert #1

The previous optional screenshot export decoded WebDriver HTTP response bytes and wrote them to a local file without validating the content. CodeQL reported `Network data written to file` (`js/http-to-file-access`). Base64 is an encoding, not validation, and a loopback service is not a reason to trust every response. Automatic screenshot export (including on failure) has been removed, along with the file-write imports and output-directory option. Browser assertions and console diagnostics are unchanged; failures still fail the process and resources are cleaned up in `finally`. If visual inspection is needed, capture screenshots manually in a separate browser session. No CodeQL suppression or exclusion has been added. The new CodeQL run is required to confirm the finding no longer appears.

## Browser startup reliability

CI uses a bounded 90-second deadline for creating the ChromeDriver session, 45 seconds for normal HTTP commands (longer than the 30-second WebDriver page-load and 15-second script limits), 2 seconds per readiness probe, and 10 seconds for session cleanup. The test logs the browser startup stage and the failing command with its deadline. Session creation is not retried automatically; failure is still fatal, and the six viewport checks and security scans are not skipped. This fixes the previous 15-second client deadline that could abort Chrome launch on a busy runner. Vite's deprecated envFile option is replaced by envDir: false to keep local environment files out of this test.

## Login and sidebar cleanup

The browser audit also checks the signed-out login footer at all six viewport sizes: a single centered help control, no privacy or access-policy controls, no overflow or clipped text, a 44px minimum touch target, a working help dialog, Escape dismissal and focus restoration. The sidebar keeps Switch account and no longer contains the campus card or a demo label. The campus map identity is unchanged.

## Unified sign-in UI

The sign-in form includes opt-in remembered email, password recovery and help text links, native passkey entry, and inline Terms of Service and Privacy Policy links. The audit checks four role MFA gates and all login dialogs at six viewport sizes, including recovery acknowledgement through a fictional fixture. It does not send actual recovery emails or exercise device biometrics.

## Login layout and authenticator refinement

The existing campus brand is retained. The email/password form leads, followed by one aligned row each for Google, Microsoft and passkey. Remember me and Forgot password share a row; Help is centered on its own line. Successful controller notices render in a fixed top-centered nine-second toast, pausing on hover/focus, dismissible without changing layout. Errors and recovery instructions remain persistent. Existing authenticator factors open code entry automatically; new enrollment requires an explicit action, with centered QR and optional manual key. The responsive suite checks single-line provider labels, equal widths, consistent spacing, aligned form options, six enrollment viewports, toast lifetime/no reflow, and desktop/mobile dark mode. The test QR is a harmless fictional image; no live credentials or screenshots are persisted by the browser audit.

## Authentication interaction refinements

All alternate sign-in methods use independent full-width rows below LOGIN. The eye toggle uses an animated SVG and a real accessible button; the main LOGIN button has no arrow. Only the selected in-flight action displays a three-dot indicator; competing controls are disabled until its actual promise settles. No artificial production delay is added. The authenticator screen displays a two-step setup progress bar for new enrollment, a centered real Supabase QR when available, a manual key disclosure and six visual code cells backed by one native text input (numeric input mode, one-time-code autocomplete, leading zeros and paste). Existing factors go directly to the challenge. The browser suite exercises eye visibility, delayed failure recovery for all four sign-in buttons, verification and reduced-motion behavior using fictional fixture operations. No production auth settings or permissions changed. Input patterns follow the native-input guidance at https://web.dev/articles/sms-otp-form and the user's provided authenticator design references; no third-party UI code or new dependencies copied.

OAuth buttons retain progress after a validated navigation is initiated, and recover on browser Back or a 20-second redirect watchdog. Unit tests distinguish navigation initiation from failure; the isolated browser fixture tests redirect feedback and formatted code paste without using live providers or the host clipboard.

## Centered authentication layout

The split-screen and mobile hero are replaced by one compact centered card on a fixed burgundy/navy/gold animated background. Three existing local QCU photographs (campus gate, main building, plaza) crossfade at nine-second intervals; loaded images only, with gradient fallback, pointer-responsive lighting, pause control, page-visibility pause and reduced-motion support. No external image requests, fake campus photos or new dependencies. The full-size legal sentence is intended to fit on one line at desktop widths, wrapping naturally on narrow devices. Errors are plain red text adjacent to the affected field or action, with accessible invalid/description state; server messages remain generic to avoid user enumeration. Normal-height screens fit the compact card; short screens, zoom and long messages may scroll without clipping. The browser regression suite verifies the new geometry, local image loading and pause, field validation and failed-request placement. Additional Wikimedia Commons source was located but binary retrieval was unavailable; original repository photo resolution is not independently verified or artificially upscaled.
