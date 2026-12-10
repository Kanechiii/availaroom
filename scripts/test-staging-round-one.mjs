// One-time setup: npm install --no-save --package-lock=false playwright
// On macOS or Linux: npx playwright install chromium
// On Windows: uses the installed Microsoft Edge.
// Run: node scripts/test-staging-round-one.mjs [YYYY-MM-DD]
// This writes fictional reservations to the staging test room.
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";

const staging = "https://availaroom-staging.vercel.app/";
const profileRoot = join(process.env.LOCALAPPDATA || homedir(), ".availaroom-round-one");
const roleTimeout = 300_000;
const liveTimeout = 20_000;

function manilaDate(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type).value).join("-");
}

const date = process.argv[2] ?? manilaDate(new Date(Date.now() + 86_400_000));
const start = Date.parse(date + "T08:00:00+08:00");
assert(
  /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(start) &&
    manilaDate(new Date(start)) === date && start > Date.now(),
  "Choose a future test date in YYYY-MM-DD format. All test times are PHT.",
);

const roomName = "TEST-102 · Fictional Test Classroom";
const buildingName = "Staging Building A · Fictional Staging Campus";
const runId = new Date().toISOString();
const initial = "Round 1 " + runId + " — initial";
const queued = "Round 1 " + runId + " — pending overlap";
const late = "Round 1 " + runId + " — overlap after approval";
const conflict = /approved booking (in the selected interval|overlaps)/i;
const contexts = [];
const failures = [];

const button = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" });
const heading = (page, name, level) => page.getByRole("heading", { name, level, exact: true });
const record = (page, purpose) => page.getByRole("article").filter({
  has: page.getByText(purpose, { exact: true }),
});
const status = (article, label) => article.getByText(label, { exact: true });

async function signIn(chromium, profile, label, account) {
  const context = await chromium.launchPersistentContext(join(profileRoot, profile), {
    headless: false,
    channel: process.platform === "win32" ? "msedge" : undefined,
  });
  contexts.push(context);
  context.setDefaultTimeout(12_000);
  const page = context.pages()[0] ?? await context.newPage();
  await page.goto(staging, { waitUntil: "domcontentloaded" });
  console.log("If prompted, complete Vercel access and sign in as " + account + " in the " + label + " window.");
  await page.getByRole("navigation", { name: "Assigned account role" })
    .getByRole("button", { name: label, exact: true, pressed: true })
    .waitFor({ timeout: roleTimeout });
  assert.equal(new URL(page.url()).origin, new URL(staging).origin);
  return page;
}

async function verifyFixture(admin, student) {
  await button(admin, "Room inventory").click();
  const inventory = admin.locator('[aria-label="Registered inventory"]');
  const fixture = inventory.locator("details").filter({
    has: admin.getByText("TEST-A · Staging Building A", { exact: true }),
  });
  await fixture.locator("summary").click();
  await fixture.getByText(roomName, { exact: true }).waitFor();
  await fixture.getByText(/Floor 1 · 40 seats/).waitFor();
  console.log("PASS Existing fictional fixture TEST-102 is registered under TEST-A with 40 seats.");
  console.log("UNVERIFIED Whether legacy Bautista Building and IK604 were intended as fictional records.");
  console.log("Previously tested: registering TEST-102. This run reuses it.");

  await button(student, "Campus Directory").click();
  const room = student.getByRole("article").filter({ has: heading(student, roomName, 3) });
  await room.getByText(buildingName + " · Floor 1 · 40 seats", { exact: true }).waitFor();
  await student.getByLabel("Availability start").fill(date + "T08:00");
  await student.getByLabel("Availability end").fill(date + "T11:00");
  await room.getByText("No approved conflict", { exact: true }).waitFor();
  console.log("PASS Student sees TEST-102 with no approved conflict for 08:00–11:00 PHT on " + date + ".");
  await button(admin, /^Reservation review(?:\s+\d+)?$/).click();
  await heading(admin, "Reservation review", 2).waitFor();
}

async function submit(student, purpose, from, to) {
  await button(student, "Request a room").click();
  await student.getByRole("combobox", { name: "Room", exact: true })
    .selectOption({ label: roomName + " · Staging Building A" });
  await student.getByLabel("Start date and time", { exact: true }).fill(date + "T" + from);
  await student.getByLabel("End date and time", { exact: true }).fill(date + "T" + to);
  await student.getByRole("textbox", { name: "Purpose", exact: true }).fill(purpose);
  await button(student, "Submit reservation request").click();
}

async function verifyLive(page, target, label) {
  try {
    await target.waitFor({ timeout: liveTimeout });
    console.log("PASS " + label + " updated without refresh.");
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    failures.push(label + " did not update within 20 seconds.");
    console.error("FAIL " + failures.at(-1) + " Refreshing to continue the remaining checks.");
    await button(page, "Refresh").click();
    await target.waitFor();
  }
}

async function approve(admin, article) {
  await button(article, "Approve").click();
  await button(admin.getByRole("dialog", { name: "Approve reservation?" }), "Confirm action").click();
  await status(article, "Approved").waitFor();
}

async function run() {
  const { chromium } = await import("playwright");
  const readiness = await Promise.allSettled([
    signIn(chromium, "administrator", "Admin", "Account B (Administrator)"),
    signIn(chromium, "student", "Student", "Account A (Student)"),
  ]);
  for (const result of readiness) {
    if (result.status === "rejected") throw result.reason;
  }
  const [admin, student] = readiness.map(result => result.value);
  console.log("PASS Administrator dashboard and Student dashboard are both open.");

  await verifyFixture(admin, student);
  await submit(student, initial, "08:00", "10:00");
  await button(student, "My reservations").click();
  await status(record(student, initial), "Pending").waitFor();
  console.log("PASS Student submitted a request and saw Pending.");

  const first = record(admin, initial);
  await verifyLive(admin, status(first, "Pending"), "Already-open administrator queue");

  // Queue a second request before approving the first so the admin UI receives
  // a pending conflict through the normal student flow.
  await submit(student, queued, "09:00", "11:00");
  await button(student, "My reservations").click();
  await status(record(student, queued), "Pending").waitFor();
  const overlapping = record(admin, queued);
  await verifyLive(admin, status(overlapping, "Pending"), "Overlapping pending request");
  console.log("PASS Student submitted a second request with an overlapping schedule.");

  await approve(admin, first);
  console.log("PASS Administrator approved the first request.");
  await verifyLive(student, status(record(student, initial), "Approved"), "Student reservation status");
  await status(overlapping, "Pending").waitFor();
  await admin.getByText("Saving and refreshing records…", { exact: true }).waitFor({ state: "hidden" });
  assert(await button(admin, "Refresh").isEnabled(), "Administrator controls are unavailable.");
  const overlapApproval = button(overlapping, "Approve");
  if (await overlapApproval.isEnabled()) {
    await overlapApproval.click();
    await button(admin.getByRole("dialog", { name: "Approve reservation?" }), "Confirm action").click();
    await admin.getByRole("alert").filter({ hasText: /overlap|conflicts with an approved/i }).first().waitFor();
    await status(overlapping, "Pending").waitFor();
    assert.equal(await status(overlapping, "Approved").count(), 0);
    console.log("PASS The administrator received a conflict and the overlap stayed pending.");
  } else {
    console.log("PASS Administrator approval is disabled for the pending overlap.");
  }

  await submit(student, late, "09:00", "11:00");
  await student.getByText("This room is restricted or has an approved booking in the selected interval. Choose another room or time.", { exact: true })
    .or(student.getByRole("alert").filter({ hasText: conflict })).first().waitFor();
  await button(student, "My reservations").click();
  assert.equal(await record(student, late).count(), 0, "The post-approval overlap was unexpectedly saved.");
  console.log("PASS The Student form blocks an overlapping request after approval.");
  console.log("Fixture reservations remain in staging for review. Use a different free date for a rerun.");
  if (failures.length) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  console.error("Round 1 stopped:", error.message);
  process.exitCode = 1;
} finally {
  await Promise.allSettled(contexts.map(context => context.close()));
}
