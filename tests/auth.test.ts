import { afterEach, describe, expect, it, vi } from "vitest";
import { readAuthConfig, readCallback, type AuthConfig } from "../src/auth/config";
import { AuthController } from "../src/auth/controller";
import { publicAuthError } from "../src/auth/errors";
import type { AuthGateway, Membership } from "../src/auth/types";
import { initialAuthScreen, resolveAuthScreen } from "../src/auth/screen";
import { cleanDisplayName, profileDisplayName, providerDisplayName } from "../src/auth/displayName";

const config: AuthConfig = {
  supabaseUrl: "https://project.supabase.co",
  publishableKey: "sb_publishable_test",
  appUrl: "https://app.example/",
  callbackUrl: "https://app.example/auth/callback",
};
const user = { id: "10000000-0000-4000-8000-000000000001", email: "student@example.edu" };
const membership: Membership = { user_id: user.id, role: "student", status: "active" };
const stores: AuthController[] = [];
afterEach(() => {
  stores.splice(0).forEach((store) => store.dispose());
  vi.useRealTimers();
});

function fixture(href = config.appUrl) {
  let callback: (event: string) => void = () => {};
  const gateway = {
    getUser: vi.fn<AuthGateway["getUser"]>().mockResolvedValue(null),
    getMembership: vi.fn<AuthGateway["getMembership"]>().mockResolvedValue(null),
    getAssuranceLevel: vi.fn<AuthGateway["getAssuranceLevel"]>().mockResolvedValue("aal2"),
    getMfaOptions: vi.fn<AuthGateway["getMfaOptions"]>().mockResolvedValue({ totp: [], otherVerified: false }),
    enrollTotp: vi.fn<AuthGateway["enrollTotp"]>().mockResolvedValue({ factorId: "fixture-factor", setupKey: "fictional-enrollment-key" }),
    verifyTotp: vi.fn<AuthGateway["verifyTotp"]>().mockResolvedValue(undefined),
    exchangeCode: vi.fn<AuthGateway["exchangeCode"]>().mockResolvedValue("signin"),
    signInWithPasskey: vi.fn<AuthGateway["signInWithPasskey"]>().mockResolvedValue(undefined),
    registerPasskey: vi.fn<AuthGateway["registerPasskey"]>().mockResolvedValue(undefined),
    signIn: vi.fn<AuthGateway["signIn"]>().mockResolvedValue(undefined),
    oauthUrl: vi
      .fn<AuthGateway["oauthUrl"]>()
      .mockResolvedValue(`${config.supabaseUrl}/auth/v1/authorize?provider=google`),
    requestReset: vi.fn<AuthGateway["requestReset"]>().mockResolvedValue(undefined),
    updatePassword: vi.fn<AuthGateway["updatePassword"]>().mockResolvedValue(undefined),
    signOut: vi.fn<AuthGateway["signOut"]>().mockResolvedValue(undefined),
    clearLocalSession: vi.fn<AuthGateway["clearLocalSession"]>(),
    listen: vi.fn<AuthGateway["listen"]>().mockImplementation((listener) => {
      callback = listener;
      return () => {};
    }),
  };
  const browser = { href: () => href, replace: vi.fn(), navigate: vi.fn(), online: vi.fn(() => true) };
  const store = new AuthController(gateway, config, browser);
  stores.push(store);
  return { store, gateway, browser, event: (event: string) => callback(event) };
}

describe("public config and callback boundaries", () => {
  const env = {
    VITE_SUPABASE_URL: config.supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: config.publishableKey,
    VITE_APP_URL: config.appUrl,
  };
  it("fails closed when config is absent or the key is privileged", () => {
    expect(readAuthConfig({}, "https://app.example")).toBeNull();
    expect(
      readAuthConfig(
        { ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_do_not_ship" },
        "https://app.example",
      ),
    ).toBeNull();
    expect(
      readAuthConfig(
        { ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "eyJlegacyJwt" },
        "https://app.example",
      ),
    ).toBeNull();
  });
  it("requires the configured app origin and production HTTPS", () => {
    expect(readAuthConfig(env, "https://evil.example")).toBeNull();
    expect(
      readAuthConfig(
        { ...env, VITE_SUPABASE_URL: "http://project.supabase.co" },
        "https://app.example",
      ),
    ).toBeNull();
    expect(
      readAuthConfig(
        { ...env, VITE_APP_URL: "https://user:password@app.example" },
        "https://app.example",
      ),
    ).toBeNull();
  });
  it("supports a fixed localhost callback and subpath", () => {
    expect(
      readAuthConfig(
        { ...env, VITE_APP_URL: "http://localhost:8443/rooms" },
        "http://localhost:8443",
      )?.callbackUrl,
    ).toBe("http://localhost:8443/rooms/auth/callback");
  });
  it("ignores arbitrary code parameters outside the callback", () => {
    expect(readCallback(`${config.appUrl}?code=unrelated`, config)).toBeNull();
    expect(readCallback(`https://evil.example/auth/callback?code=unrelated`, config)).toBeNull();
  });
});

describe("authentication and approval", () => {
  it("leaves missing config unavailable", async () => {
    const store = new AuthController(null, null, {
      href: () => config.appUrl,
      replace() {},
      navigate() {},
    });
    stores.push(store);
    await store.start();
    await store.signInWithPassword("a@example.edu", "irrelevant");
    expect(store.getSnapshot().status).toBe("unconfigured");
    expect(store.getSnapshot().role).toBeNull();
  });
  it("bootstraps a signed-out browser without an access query", async () => {
    const { store, gateway } = fixture();
    await store.start();
    expect(store.getSnapshot().status).toBe("signed-out");
    expect(gateway.getMembership).not.toHaveBeenCalled();
  });
  it("requires explicit membership even when identity is valid", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue({ ...user, user_metadata: { role: "admin" } } as typeof user);
    await store.start();
    expect(store.getSnapshot()).toMatchObject({ status: "pending", role: null });
    expect(gateway.getMembership).toHaveBeenCalledWith(user.id);
  });
  it.each(["student", "instructor", "security", "admin"] as const)(
    "uses only approved database role %s",
    async (role) => {
      const { store, gateway } = fixture();
      gateway.getUser.mockResolvedValue(user);
      gateway.getMembership.mockResolvedValue({ ...membership, role });
      await store.start();
      expect(store.getSnapshot()).toMatchObject({ status: "active", role });
    },
  );
  it("denies suspended members and unrecognized/mismatched access records", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({ ...membership, status: "suspended" });
    await store.start();
    expect(store.getSnapshot()).toMatchObject({ status: "suspended", role: null });
    gateway.getMembership.mockResolvedValue({ ...membership, user_id: "someone-else" });
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({ status: "error", role: null });
    gateway.getMembership.mockResolvedValue({ ...membership, role: "superuser" } as Membership);
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({ status: "error", role: null });
  });
  it("revokes visible access on a failed recheck and allows explicit retry", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    gateway.getMembership.mockRejectedValueOnce(new TypeError("raw network/internal details"));
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({ status: "error", role: null });
    expect(store.getSnapshot().error).not.toContain("raw");
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({ status: "active", role: "student" });
  });
  it("cannot restore a dashboard from a response arriving after logout", async () => {
    const { store, gateway } = fixture();
    await store.start();
    gateway.getUser.mockResolvedValue(user);
    let resolve!: (value: Membership) => void;
    gateway.getMembership.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const refresh = store.refreshAccess();
    await Promise.resolve();
    await store.signOut();
    resolve(membership);
    await refresh;
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", user: null, role: null });
  });
  it("never calls the API from within the auth event callback", async () => {
    vi.useFakeTimers();
    const { store, gateway, event } = fixture();
    await store.start();
    gateway.getUser.mockClear();
    event("TOKEN_REFRESHED");
    expect(gateway.getUser).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(gateway.getUser).toHaveBeenCalledTimes(1);
  });
  it("preserves password bytes and prevents double submission", async () => {
    const { store, gateway } = fixture();
    await store.start();
    let resolve!: () => void;
    gateway.signIn.mockReturnValue(
      new Promise<void>((done) => {
        resolve = done;
      }),
    );
    const first = store.signInWithPassword(" user@example.edu ", "  exact password  ");
    await store.signInWithPassword("user@example.edu", "second");
    expect(gateway.signIn).toHaveBeenCalledTimes(1);
    expect(gateway.signIn).toHaveBeenCalledWith("user@example.edu", "  exact password  ");
    resolve();
    await first;
    expect(store.getSnapshot().busy).toBe(false);
  });
});

describe("PKCE and provider redirects", () => {
  it("scrubs the callback and exchanges a single-use code once under double initialization", async () => {
    const { store, gateway, browser } = fixture(
      `${config.callbackUrl}?code=single-use&next=https://evil.example`,
    );
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await Promise.all([store.start(), store.start()]);
    expect(gateway.exchangeCode).toHaveBeenCalledTimes(1);
    expect(browser.replace).toHaveBeenCalledWith(config.appUrl);
    expect(browser.replace.mock.invocationCallOrder[0]).toBeLessThan(
      gateway.exchangeCode.mock.invocationCallOrder[0],
    );
    expect(store.getSnapshot().status).toBe("active");
  });
  it("fails closed after cancelled consent without displaying provider text", async () => {
    const { store, gateway, browser } = fixture(
      `${config.callbackUrl}?error=access_denied&error_description=secret-provider-detail`,
    );
    await store.start();
    expect(gateway.exchangeCode).not.toHaveBeenCalled();
    expect(gateway.getUser).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", role: null });
    expect(store.getSnapshot().error).toContain("cancelled");
    expect(store.getSnapshot().error).not.toContain("secret");
    expect(browser.replace).toHaveBeenCalledWith(config.appUrl);
  });
  it("rejects implicit bearer-token callbacks", async () => {
    const { store, gateway } = fixture(
      `${config.callbackUrl}#access_token=do-not-accept&refresh_token=secret`,
    );
    await store.start();
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", role: null });
    expect(gateway.exchangeCode).not.toHaveBeenCalled();
  });
  it("handles an expired/missing PKCE verifier safely", async () => {
    const { store, gateway } = fixture(`${config.callbackUrl}?code=expired`);
    gateway.exchangeCode.mockRejectedValue({
      code: "pkce_code_verifier_not_found",
      message: "sensitive detail",
    });
    await store.start();
    expect(store.getSnapshot().status).toBe("signed-out");
    expect(store.getSnapshot().error).toContain("different browser");
  });
  it.each(["google", "azure"] as const)("passes the fixed callback to %s", async (provider) => {
    const { store, gateway, browser } = fixture();
    await store.start();
    expect(await store.signInWithOAuth(provider)).toBe(true);
    expect(gateway.oauthUrl).toHaveBeenCalledWith(provider, config.callbackUrl);
    expect(browser.navigate).toHaveBeenCalledOnce();
  });
  it("refuses an unexpected OAuth redirect destination", async () => {
    const { store, gateway, browser } = fixture();
    await store.start();
    gateway.oauthUrl.mockResolvedValue("https://evil.example/auth/v1/authorize");
    expect(await store.signInWithOAuth("google")).toBe(false);
    expect(browser.navigate).not.toHaveBeenCalled();
    expect(store.getSnapshot().error).toBeTruthy();
  });
});

describe("recovery and safe errors", () => {
  it("does not reveal unknown-email recovery requests", async () => {
    const { store, gateway } = fixture();
    await store.start();
    gateway.requestReset.mockRejectedValue({ code: "user_not_found" });
    expect(await store.requestPasswordReset("unknown@example.edu")).toBe(true);
    expect(gateway.requestReset).toHaveBeenCalledWith(
      "unknown@example.edu",
      `${config.callbackUrl}?flow=recovery`,
    );
  });
  it("does not permit password updates outside a recovery session", async () => {
    const { store, gateway } = fixture();
    await store.start();
    expect(await store.updatePassword("a long new password")).toBe(false);
    expect(gateway.updatePassword).not.toHaveBeenCalled();
  });
  it("keeps the recovery panel blocked and mounted during a password update recheck",async()=>{
    const {store,gateway}=fixture(config.callbackUrl+"?code=recovery&flow=recovery");
    gateway.exchangeCode.mockResolvedValue("recovery");
    gateway.getUser.mockResolvedValue(user);
    await store.start();
    let finish!:(value:typeof user)=>void;
    gateway.getUser.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const pending=store.updatePassword("fictional-password-123");
    expect(store.getSnapshot()).toMatchObject({status:"recovery",role:null,busy:true});
    expect(gateway.updatePassword).not.toHaveBeenCalled();
    finish(user);
    expect(await pending).toBe(true);
    expect(store.getSnapshot().status).toBe("signed-out");
  });
  it("keeps the challenge mounted while verifying without unlocking an unverified session",async()=>{
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    let finish!:(value:typeof user)=>void;
    gateway.getUser.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const pending=store.verifyMfa("fixture-factor","123456");
    await vi.waitFor(()=>expect(gateway.getUser).toHaveBeenCalledTimes(2));
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null,busy:true});
    finish(user);
    expect(await pending).toBe(false);
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null,busy:false});
  });
  it("enforces the recovery minimum and signs out after a successful update", async () => {
    const { store, gateway } = fixture(`${config.callbackUrl}?code=recovery&flow=recovery`);
    gateway.exchangeCode.mockResolvedValue("recovery");
    gateway.getUser.mockResolvedValue(user);
    await store.start();
    expect(store.getSnapshot().status).toBe("recovery");
    expect(await store.updatePassword("short")).toBe(false);
    expect(gateway.updatePassword).not.toHaveBeenCalled();
    expect(await store.updatePassword("  long new password  ")).toBe(true);
    expect(gateway.updatePassword).toHaveBeenCalledWith("  long new password  ");
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", user: null, role: null });
    expect(gateway.clearLocalSession).toHaveBeenCalled();
  });
  it("reports a changed password accurately if server revocation then fails", async () => {
    const { store, gateway } = fixture(`${config.callbackUrl}?code=recovery&flow=recovery`);
    gateway.exchangeCode.mockResolvedValue("recovery");
    gateway.getUser.mockResolvedValue(user);
    gateway.signOut.mockRejectedValue(new TypeError("offline"));
    await store.start();
    expect(await store.updatePassword("a long new password")).toBe(true);
    expect(store.getSnapshot().notice).toContain("Password updated");
    expect(store.getSnapshot().error).toContain("revocation");
    expect(store.getSnapshot().status).toBe("signed-out");
  });
  it("clears local access even when server logout cannot be confirmed", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    gateway.signOut.mockRejectedValue(new TypeError("offline"));
    await store.signOut();
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", role: null, user: null });
    expect(gateway.clearLocalSession).toHaveBeenCalled();
  });
  it("distinguishes a project email quota from generic authentication throttling", () => {
    const error = publicAuthError({
      code: "over_email_send_rate_limit",
      status: 429,
      message: "private@example.edu: token=secret",
    });
    expect(error).toContain("email sending limit");
    expect(error).toContain("contact your administrator");
    expect(error).not.toContain("Too many attempts");
    expect(error).not.toContain("private@example.edu");
    expect(error).not.toContain("token=secret");
    expect(publicAuthError({ code: "over_request_rate_limit", status: 429 })).toContain("Too many attempts");
    expect(publicAuthError({ code: "over_email_send_rate_limit" })).toBe(error);
  });
  it("leaves recovery signed out and retryable after a project email quota failure", async () => {
    const { store, gateway } = fixture();
    await store.start();
    gateway.requestReset.mockRejectedValueOnce({
      code: "over_email_send_rate_limit",
      status: 429,
      message: "private provider details",
    });
    expect(await store.requestPasswordReset("student@example.edu")).toBe(false);
    expect(store.getSnapshot()).toMatchObject({
      status: "signed-out",
      user: null,
      role: null,
      busy: false,
      notice: null,
    });
    expect(store.getSnapshot().error).toContain("email sending limit");
    expect(store.getSnapshot().error).not.toContain("private provider details");
    expect(gateway.requestReset).toHaveBeenCalledTimes(1);
    // Explicit user retry only. No automatic loop or guessed cooldown.
    expect(await store.requestPasswordReset("student@example.edu")).toBe(true);
    expect(gateway.requestReset).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().error).toBeNull();
  });
  it("coalesces duplicate password sign-ins and blocks competing auth actions while the request is pending", async () => {
    const { store, gateway } = fixture();
    await store.start();
    let reject!: (reason: unknown) => void;
    gateway.signIn.mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }));
    const pending = store.signInWithPassword("student@example.edu", "fictional-password");
    expect(store.getSnapshot().busy).toBe(true);
    await store.signInWithPassword("student@example.edu", "fictional-password");
    expect(await store.requestPasswordReset("student@example.edu")).toBe(false);
    expect(await store.signInWithOAuth("google")).toBe(false);
    await store.signInWithPasskey();
    expect(gateway.signIn).toHaveBeenCalledTimes(1);
    expect(gateway.requestReset).not.toHaveBeenCalled();
    expect(gateway.oauthUrl).not.toHaveBeenCalled();
    expect(gateway.signInWithPasskey).not.toHaveBeenCalled();
    reject({ code: "over_request_rate_limit", status: 429, message: "private provider details" });
    await pending;
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", user: null, role: null, busy: false });
    expect(store.getSnapshot().error).toContain("Too many attempts");
    expect(store.getSnapshot().error).not.toContain("private provider details");
    expect(gateway.signIn).toHaveBeenCalledTimes(1);
  });
  it("does not automatically repeat a rate-limited recovery request or send concurrent reset emails", async () => {
    const { store, gateway } = fixture();
    await store.start();
    let reject!: (reason: unknown) => void;
    gateway.requestReset.mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }));
    const pending = store.requestPasswordReset("student@example.edu");
    expect(store.getSnapshot().busy).toBe(true);
    expect(await store.requestPasswordReset("student@example.edu")).toBe(false);
    expect(gateway.requestReset).toHaveBeenCalledTimes(1);
    reject({ code: "over_request_rate_limit", status: 429 });
    expect(await pending).toBe(false);
    expect(store.getSnapshot()).toMatchObject({ status: "signed-out", busy: false, role: null });
    expect(store.getSnapshot().error).toContain("Too many attempts");
    expect(gateway.requestReset).toHaveBeenCalledTimes(1);
    expect(await store.requestPasswordReset("student@example.edu")).toBe(true);
    expect(gateway.requestReset).toHaveBeenCalledTimes(2);
  });
  it("gives the same public credential error for unknown, incorrect, unconfirmed and banned accounts", () => {
    const errors = ["invalid_credentials", "user_not_found", "email_not_confirmed", "user_banned"];
    const messages = errors.map(code => publicAuthError({code, message:"private account status"}));
    expect(new Set(messages).size).toBe(1);
    expect(messages[0]).not.toContain("private account status");
  });
  it("maps rate limits without echoing raw server messages", () => {
    expect(publicAuthError({ status: 429, message: "token=secret" })).toContain(
      "Too many attempts",
    );
    expect(
      publicAuthError({ code: "unexpected", message: "SQL/private information" }),
    ).not.toContain("SQL");
  });
});

describe("dashboard transitions and profile names", () => {
  it("opens Home on a fresh visit, restores a dashboard refresh and preserves the callback", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    expect(resolveAuthScreen(store.getSnapshot(), initialAuthScreen("/", null))).toBe("landing");
    expect(resolveAuthScreen(store.getSnapshot(), initialAuthScreen("/", "dashboard"))).toBe("student");
    expect(resolveAuthScreen(store.getSnapshot(), initialAuthScreen("/auth/callback", "dashboard"))).toBe("student");
    expect(initialAuthScreen("/auth/callback/", null)).toBe("login");
    expect(initialAuthScreen("/", "admin")).toBe("landing");
    expect(gateway.verifyTotp).not.toHaveBeenCalled();
    expect(gateway.signOut).not.toHaveBeenCalled();
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.refreshAccess();
    expect(resolveAuthScreen(store.getSnapshot(), initialAuthScreen("/", "dashboard"))).toBe("login");
  });
  it("preserves a verified session offline, rechecks on reconnect, and denies revoked access", async () => {
    const { store, gateway, browser } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    browser.online.mockReturnValue(false);
    gateway.getUser.mockClear();
    await store.refreshAccess(true);
    expect(gateway.getUser).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toMatchObject({status:"active",role:"student"});
    browser.online.mockReturnValue(true);
    await store.refreshAccess();
    expect(gateway.getUser).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({status:"active",role:"student"});
    expect(gateway.verifyTotp).not.toHaveBeenCalled();
    gateway.getMembership.mockResolvedValue({...membership,status:"suspended"});
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({status:"suspended",role:null});
  });
  it("keeps a returning approved OAuth user out of the login and approval panels during verification", async () => {
    const { store, gateway, event } = fixture(`${config.callbackUrl}?code=single-use`);
    const namedUser = { ...user, displayName: "Sample Campus User" };
    gateway.getUser.mockResolvedValue(namedUser);
    let finishMembership!: (value: Membership) => void;
    gateway.getMembership.mockReturnValue(new Promise((resolve) => { finishMembership = resolve; }));
    const rendered = [resolveAuthScreen(store.getSnapshot(), "login")];
    const unsubscribe = store.subscribe(() => rendered.push(resolveAuthScreen(store.getSnapshot(), "login")));
    const start = store.start();
    await vi.waitFor(() => expect(gateway.getMembership).toHaveBeenCalledWith(user.id));
    expect(resolveAuthScreen(store.getSnapshot(), "login")).toBe("transition");
    expect(store.getSnapshot().role).toBeNull();
    event("SIGNED_IN");
    finishMembership(membership);
    await start;
    unsubscribe();
    expect(rendered).not.toContain("login");
    expect(rendered).not.toContain("landing");
    expect(rendered[rendered.length - 1]).toBe("student");
    expect(store.getSnapshot().user?.displayName).toBe("Sample Campus User");
    expect(gateway.getMembership).toHaveBeenCalledTimes(1);
    expect(resolveAuthScreen(store.getSnapshot(), "auto")).toBe("student");
    expect(resolveAuthScreen(store.getSnapshot(), "landing")).toBe("landing");
  });

  it.each(["google", "azure"] as const)("uses the same callback screen for %s", async (provider) => {
    const { store, gateway } = fixture(`${config.callbackUrl}?code=${provider}-test`);
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    expect(resolveAuthScreen(store.getSnapshot(), "login")).toBe("transition");
    await store.start();
    expect(resolveAuthScreen(store.getSnapshot(), "login")).toBe("student");
  });

  it("still presents genuine pending, suspended, and access-error screens", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    await store.start();
    expect(store.getSnapshot().status).toBe("pending");
    expect(resolveAuthScreen(store.getSnapshot(), "auto")).toBe("login");
    gateway.getMembership.mockResolvedValue({ ...membership, status: "suspended" });
    await store.refreshAccess();
    expect(store.getSnapshot().status).toBe("suspended");
    expect(resolveAuthScreen(store.getSnapshot(), "auto")).toBe("login");
    gateway.getMembership.mockRejectedValue(new Error("test failure"));
    await store.refreshAccess();
    expect(store.getSnapshot().status).toBe("error");
    expect(resolveAuthScreen(store.getSnapshot(), "auto")).toBe("login");
  });

  it("preserves the dashboard during an active same-account recheck", async () => {
    const { store, gateway } = fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    const refresh = store.refreshAccess();
    expect(resolveAuthScreen(store.getSnapshot(), "student")).toBe("student");
    await refresh;
    expect(resolveAuthScreen(store.getSnapshot(), "student")).toBe("student");
  });

  it("extracts Google and Microsoft display names and handles missing metadata", () => {
    expect(providerDisplayName({ full_name: "  Sample   Google User  " })).toBe("Sample Google User");
    expect(providerDisplayName({ name: "Sample Microsoft User" })).toBe("Sample Microsoft User");
    expect(providerDisplayName({}, { given_name: "Sample", family_name: "User" })).toBe("Sample User");
    expect(providerDisplayName({ name: "user@example.org", role: "admin" })).toBeUndefined();
    expect(cleanDisplayName(null)).toBeUndefined();
    expect(cleanDisplayName("A".repeat(150))).toHaveLength(120);
  });

  it("replaces legacy email aliases and demo names without losing intentional edits", () => {
    const namedUser = { ...user, displayName: "Sample Campus User" };
    expect(profileDisplayName(namedUser, "student", "Demo Name")).toBe("Sample Campus User");
    expect(profileDisplayName(namedUser, "Demo Name", "Demo Name")).toBe("Sample Campus User");
    expect(profileDisplayName(namedUser, "user@example.org", "Demo Name")).toBe("Sample Campus User");
    expect(profileDisplayName(namedUser, "My Chosen Name", "Demo Name")).toBe("My Chosen Name");
    expect(profileDisplayName(user, undefined, "Demo Name")).toBe("AvailaRoom user");
    expect(profileDisplayName(null, "Unrelated User", "Demo Name")).toBe("Demo Name");
  });
});

describe("staff sign-in and mandatory step-up", () => {
  it.each(["google", "azure"] as const)("routes an approved instructor from %s straight to the instructor dashboard", async (provider) => {
    const {store,gateway}=fixture(config.callbackUrl+"?code="+provider);
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role:"instructor"});
    await store.start();
    expect(resolveAuthScreen(store.getSnapshot(),"login")).toBe("instructor");
    expect(gateway.getAssuranceLevel).toHaveBeenCalled();
  });
  it.each(["student","instructor","security","admin"] as const)("blocks %s at first factor and unlocks only after verified assurance", async (role) => {
    const {store,gateway}=fixture(config.callbackUrl+"?code=staff");
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role});
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null});
    expect(resolveAuthScreen(store.getSnapshot(),role)).toBe("login");
    expect(await store.getMfaOptions()).toEqual({totp:[],otherVerified:false});
    expect(await store.enrollMfa()).toEqual({factorId:"fixture-factor",setupKey:"fictional-enrollment-key"});
    expect(await store.verifyMfa("fixture-factor","bad")).toBe(false);
    expect(gateway.verifyTotp).not.toHaveBeenCalled();
    expect(await store.verifyMfa("fixture-factor","123456")).toBe(false);
    expect(store.getSnapshot().role).toBeNull();
    gateway.verifyTotp.mockRejectedValueOnce({code:"mfa_verification_failed",message:"private detail"});
    expect(await store.verifyMfa("fixture-factor","123456")).toBe(false);
    expect(store.getSnapshot().error).not.toContain("private detail");
    gateway.getAssuranceLevel.mockResolvedValue("aal2");
    expect(await store.verifyMfa("fixture-factor","123456")).toBe(true);
    expect(resolveAuthScreen(store.getSnapshot(),"login")).toBe(role);
  });
  it("fails closed when assurance cannot be checked, even with an approved admin membership", async () => {
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role:"admin"});
    gateway.getAssuranceLevel.mockRejectedValue(new Error("private network detail"));
    await store.start();
    expect(store.getSnapshot()).toMatchObject({status:"error",role:null});
  });
  it("rechecks membership after a second factor and refuses a newly suspended account", async () => {
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role:"security"});
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    gateway.getMembership.mockResolvedValue({...membership,role:"security",status:"suspended"});
    gateway.getAssuranceLevel.mockResolvedValue("aal2");
    expect(await store.verifyMfa("fixture-factor","123456")).toBe(false);
    expect(store.getSnapshot()).toMatchObject({status:"suspended",role:null});
  });
  it("does not initiate another MFA challenge for an already verified session", async () => {
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    expect(await store.getMfaOptions()).toBeNull();
    expect(await store.enrollMfa()).toBeNull();
    expect(await store.verifyMfa("fixture-factor","123456")).toBe(false);
    expect(gateway.enrollTotp).not.toHaveBeenCalled();
    expect(gateway.verifyTotp).not.toHaveBeenCalled();
  });
  it("blocks staff access when a session falls back to aal1", async () => {
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role:"admin"});
    await store.start();
    expect(store.getSnapshot().role).toBe("admin");
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.refreshAccess();
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null});
  });
  it("ignores late enrollment after a sign-out event", async () => {
    const {store,gateway,event}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue({...membership,role:"security"});
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    let finish!: (value: {factorId:string;setupKey:string}) => void;
    gateway.enrollTotp.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const pending=store.enrollMfa();
    event("SIGNED_OUT");
    finish({factorId:"old-factor",setupKey:"fictional-old-key"});
    expect(await pending).toBeNull();
    expect(store.getSnapshot()).toMatchObject({status:"signed-out",role:null,user:null});
  });
});

describe("unified sign-in and password recovery", () => {
  it.each(["google","azure"] as const)("requires TOTP after an approved %s callback", async provider => {
    const {store,gateway}=fixture(config.callbackUrl+"?code="+provider);
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null});
  });
  it("requires TOTP for manual password and passkey sign-in",async()=>{
    const {store,gateway}=fixture();
    await store.start();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.signInWithPassword(user.email,"exact password");
    expect(store.getSnapshot().status).toBe("mfa-required");
    expect(await store.registerPasskey()).toBe(false);
    await store.signOut();
    await store.signInWithPasskey();
    expect(gateway.signInWithPasskey).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({status:"mfa-required",role:null});
  });
  it("does not allow a passkey to grant an unapproved account access",async()=>{
    const {store,gateway}=fixture();
    await store.start();
    gateway.getUser.mockResolvedValue(user);
    await store.signInWithPasskey();
    expect(store.getSnapshot()).toMatchObject({status:"pending",role:null});
  });
  it("registers a passkey only after fresh approved membership and TOTP assurance",async()=>{
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    expect(await store.registerPasskey()).toBe(true);
    expect(gateway.registerPasskey).toHaveBeenCalledTimes(1);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    expect(await store.registerPasskey()).toBe(false);
    expect(gateway.registerPasskey).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().role).toBeNull();
  });
  it("sets a separate password on the same verified account",async()=>{
    const {store,gateway}=fixture();
    gateway.getUser.mockResolvedValue(user);
    gateway.getMembership.mockResolvedValue(membership);
    await store.start();
    expect(await store.changeAccountPassword("new account password")).toBe(true);
    expect(gateway.updatePassword).toHaveBeenCalledWith("new account password");
    expect(gateway.signOut).toHaveBeenCalled();
    expect(store.getSnapshot().status).toBe("signed-out");
  });
  it("does not accept a fabricated recovery query",async()=>{
    const {store,gateway}=fixture(config.callbackUrl+"?flow=recovery");
    gateway.getUser.mockResolvedValue(user);
    await store.start();
    expect(store.getSnapshot().status).toBe("signed-out");
    expect(await store.updatePassword("new account password")).toBe(false);
    expect(gateway.updatePassword).not.toHaveBeenCalled();
  });
  it("does not accept an ordinary OAuth exchange as password recovery",async()=>{
    const {store,gateway}=fixture(config.callbackUrl+"?code=ordinary&flow=recovery");
    gateway.getUser.mockResolvedValue(user);
    await store.start();
    expect(store.getSnapshot().status).toBe("signed-out");
    expect(gateway.updatePassword).not.toHaveBeenCalled();
  });
  it("requires the existing authenticator on a verified recovery callback",async()=>{
    const {store,gateway}=fixture(config.callbackUrl+"?code=recovery&flow=recovery");
    gateway.exchangeCode.mockResolvedValue("recovery");
    gateway.getUser.mockResolvedValue(user);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    gateway.getMfaOptions.mockResolvedValue({totp:[{id:"existing-factor",name:"Authenticator"}],otherVerified:false});
    await store.start();
    expect(store.getSnapshot().status).toBe("mfa-required");
    expect(await store.updatePassword("new account password")).toBe(false);
    gateway.getAssuranceLevel.mockResolvedValue("aal2");
    expect(await store.verifyMfa("existing-factor","123456")).toBe(true);
    expect(store.getSnapshot().status).toBe("recovery");
    expect(await store.updatePassword("new account password")).toBe(true);
  });
  it("allows genuine password recovery without an existing factor, but no dashboard access",async()=>{
    const {store,gateway}=fixture(config.callbackUrl+"?code=recovery&flow=recovery");
    gateway.exchangeCode.mockResolvedValue("recovery");
    gateway.getUser.mockResolvedValue(user);
    gateway.getAssuranceLevel.mockResolvedValue("aal1");
    await store.start();
    expect(store.getSnapshot()).toMatchObject({status:"recovery",role:null});
    expect(await store.updatePassword("new account password")).toBe(true);
  });
});
