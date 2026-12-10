import { describe, expect, it } from "vitest";
import { assertStagingConfig } from "../scripts/staging-config";

const staging = "s".repeat(20);
const existing = "e".repeat(20);
const app = "https://staging.example.invalid/";
const env = { VITE_SUPABASE_URL: "https://" + staging + ".supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture", VITE_APP_URL: app };
const operator = { AVAILAROOM_STAGING_PROJECT_REF: staging, AVAILAROOM_EXISTING_PROJECT_REF: existing, AVAILAROOM_STAGING_APP_URL: app };

describe("staging build isolation", () => {
  it("accepts explicitly distinct refs and matching HTTPS URLs", () => {
    expect(assertStagingConfig(env, operator).callbackUrl).toBe(app + "auth/callback");
  });
  it("accepts the approved primary address only when both app settings match", () => {
    const primary = "https://availaroom.vercel.app/";
    const pub = { ...env, VITE_APP_URL: primary };
    const op = { ...operator, AVAILAROOM_STAGING_APP_URL: primary };
    expect(assertStagingConfig(pub, op).callbackUrl).toBe(primary + "auth/callback");
    expect(() => assertStagingConfig(pub, operator)).toThrow("Staging build blocked:");
  });
  const invalid: Array<[Record<string, string>, Record<string, string>]> = [
    [{}, operator],
    [env, {}],
    [env, { ...operator, AVAILAROOM_EXISTING_PROJECT_REF: staging }],
    [env, { ...operator, AVAILAROOM_STAGING_PROJECT_REF: "bad" }],
    [{ ...env, VITE_SUPABASE_URL: "https://" + existing + ".supabase.co" }, operator],
    [{ ...env, VITE_SUPABASE_URL: env.VITE_SUPABASE_URL + ".example.invalid" }, operator],
    [{ ...env, VITE_SUPABASE_URL: env.VITE_SUPABASE_URL + "/rest/v1" }, operator],
    [{ ...env, VITE_SUPABASE_URL: "http://localhost:54321" }, operator],
    [{ ...env, VITE_APP_URL: "https://production.example.invalid/" }, operator],
    [{ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_REPLACE_ME" }, operator],
    [{ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_" + "secret_fixture" }, operator],
    [{ ...env, VITE_EXTRA: "unexpected" }, operator],
  ];
  it.each(invalid)("rejects incomplete or mismatched configuration %#", (pub, op) => {
    expect(() => assertStagingConfig(pub, op)).toThrow("Staging build blocked:");
  });
  it.each(["http://staging.example.invalid/", "https://staging.example.invalid/sub/", "https://staging.example.invalid/?a=b", "https://127.0.0.1/", "https://localhost/", "https://staging.example.invalid:8443/", "https://user:password@staging.example.invalid/", "https://staging.example.invalid", "https://" + staging + ".supabase.co/"])("rejects unsafe app URL %s", url => {
    expect(() => assertStagingConfig({ ...env, VITE_APP_URL: url }, { ...operator, AVAILAROOM_STAGING_APP_URL: url })).toThrow("Staging build blocked:");
  });
  it("rejects alternate deployment base and does not echo supplied credentials", () => {
    expect(() => assertStagingConfig(env, operator, "/other")).toThrow("root-path hosting");
    const value = "sb_" + "secret_private_fixture";
    try { assertStagingConfig({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: value }, operator); throw new Error("unexpected success"); }
    catch (error) { expect(String(error)).toContain("Staging build blocked:"); expect(String(error)).not.toContain(value); }
  });
});
