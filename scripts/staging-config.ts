// Build-time guard: no network access or database writes.
import { isIP } from "node:net";
import { readAuthConfig } from "../src/auth/config";

const REF = /^[a-z0-9]{20}$/;
const PUBLIC_NAMES = new Set(["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_APP_URL"]);
const fail = (message: string): never => { throw new Error("Staging build blocked: " + message); };

export function assertStagingConfig(publicEnv: Record<string, string>, operatorEnv: Record<string, string>, figmaPublicUrl?: string) {
  const staging = operatorEnv.AVAILAROOM_STAGING_PROJECT_REF ?? "";
  const existing = operatorEnv.AVAILAROOM_EXISTING_PROJECT_REF ?? "";
  if (!REF.test(staging) || !REF.test(existing) || staging === existing) {
    fail("set distinct, verified staging and existing hosted project references.");
  }
  if (Object.keys(publicEnv).some(name => !PUBLIC_NAMES.has(name))) {
    fail("only the three documented public VITE settings are allowed.");
  }
  if (figmaPublicUrl) fail("staging requires root-path hosting; remove FIGMA_PUBLIC_URL.");
  const expectedApi = "https://" + staging + ".supabase.co";
  const suppliedApi = publicEnv.VITE_SUPABASE_URL;
  if (suppliedApi !== expectedApi && suppliedApi !== expectedApi + "/") {
    fail("Supabase API URL must exactly identify the approved staging project.");
  }
  const expectedApp = operatorEnv.AVAILAROOM_STAGING_APP_URL ?? "";
  const app = (() => {
    try { return new URL(expectedApp); } catch { return fail("set the approved HTTPS staging app URL."); }
  })();
  if (app.protocol !== "https:" || app.username || app.password || app.port || app.pathname !== "/" ||
      app.search || app.hash || app.href !== expectedApp || !app.hostname.includes(".") ||
      isIP(app.hostname) || app.hostname.endsWith(".localhost") || app.hostname.endsWith(".local") ||
      app.hostname.endsWith(".supabase.co") || app.hostname === "supabase.co" ||
      publicEnv.VITE_APP_URL !== expectedApp) {
    fail("app URL must match the approved HTTPS staging origin with a trailing slash and no subpath.");
  }
  const auth = readAuthConfig(publicEnv, app.origin);
  if (!auth || /replace|placeholder|your_public_key/i.test(auth.publishableKey)) {
    return fail("provide the staging project's publishable key, not a placeholder or private key.");
  }
  // The actual key/project association and operator-supplied refs must be verified separately.
  return auth;
}
