# Responsive dashboard audit

The sidebar and campus map toolbar show the university name and campus subtitle. The red workspace preview banner is removed; a plain demo-only disclosure remains in the sidebar and room request form because operational data is still not persisted.

Run `npm run test:responsive` after installing dependencies and a compatible Chrome/ChromeDriver (ChromeDriver on PATH). Optional environment variables: CHROME_BINARY, CHROMEDRIVER_PATH. The test starts its own Vite instance on loopback port 4181 and ChromeDriver on port 9517. Stop anything using those ports first.

The test renders the actual application and CSS with a fictional signed-in UI context through a separate Vite configuration that is only used by the test. It never uses live credentials, external OAuth, production database data, or an application authentication override. Normal dev/build behavior is unchanged.

Sizes: 1440x900, 1024x768, 820x1180, 768x1024, 390x844, and 320x568. Checks include horizontal page overflow, intersecting header and heading controls, campus labels and map controls, long account names, profile menu bounds and keyboard dismissal, sidebar opening/closing, 44px mobile targets, dark mode, and request dialog bounds. CI runs this test on pull requests. The scope is the shared dashboard shell and default student dashboard; other roles, individual floor plans, real OAuth and physical devices require additional checks.

## Security: CodeQL alert #1

The previous optional screenshot export decoded WebDriver HTTP response bytes and wrote them to a local file without validating the content. CodeQL reported `Network data written to file` (`js/http-to-file-access`). Base64 is an encoding, not validation, and a loopback service is not a reason to trust every response. Automatic screenshot export (including on failure) has been removed, along with the file-write imports and output-directory option. Browser assertions and console diagnostics are unchanged; failures still fail the process and resources are cleaned up in `finally`. If visual inspection is needed, capture screenshots manually in a separate browser session. No CodeQL suppression or exclusion has been added. The new CodeQL run is required to confirm the finding no longer appears.
