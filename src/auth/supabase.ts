import { createClient } from "@supabase/supabase-js";
import type { AuthConfig } from "./config";
import type { Database } from "./database.types";
import { errorCode } from "./errors";
import { providerDisplayName } from "./displayName";
import type { AuthGateway } from "./types";
import { createOperationsGateway } from "../operations/gateway";
import type { OperationsGateway } from "../operations/model";

export function createAuthGateway(config: AuthConfig): AuthGateway & {operations:OperationsGateway} {
  // Namespace storage per project so development and production sessions do not collide.
  const storageKey = `availaroom-${new URL(config.supabaseUrl).origin}-auth`;
  const client = createClient<Database>(config.supabaseUrl, config.publishableKey, {
    auth: {
      flowType: "pkce",
      // Explicit opt-in to the SDK experimental WebAuthn API. Server-side
      // passkey enablement and exact relying-party origin are still required.
      experimental: { passkey: true },
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
      storageKey,
    },
    global: {
      fetch: async (input, init) => {
        const timeout = AbortSignal.timeout(15_000);
        return fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
        });
      },
    },
  });
  return {
    operations:createOperationsGateway(client),
    async getUser() {
      const { data, error } = await client.auth.getUser();
      if (error && errorCode(error) === "AuthSessionMissingError") return null;
      if (error) throw error;
      if (!data.user) return null;
      return {
        id: data.user.id,
        email: data.user.email,
        displayName: providerDisplayName(
          data.user.user_metadata,
          ...(data.user.identities ?? []).map((identity) => identity.identity_data),
        ),
      };
    },
    async getMembership(userId) {
      // Fixed table/columns plus a structured filter; never interpolate SQL or filter grammar.
      const { data, error } = await client
        .from("memberships")
        .select("user_id, role, status")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async getAssuranceLevel() {
      const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) throw error;
      // Treat any new or unknown SDK assurance value as unverified.
      // A passkey or another MFA method must not substitute for the required
      // TOTP challenge. Also deny a stale AAL2 token after factor removal.
      const totp = data.currentAuthenticationMethods.some((method) =>
        typeof method === "string" ? method === "totp" : method.method === "totp",
      );
      return data.currentLevel === "aal2" && data.nextLevel === "aal2" && totp
        ? "aal2" : data.currentLevel === "aal1" || data.currentLevel === "aal2" ? "aal1" : null;
    },
    async getMfaOptions() {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) throw error;
      return {
        totp: data.totp.filter((factor) => factor.status === "verified").map((factor) => ({
          id: factor.id, name: factor.friendly_name || "Authenticator app",
        })),
        otherVerified: data.all.some((factor) => factor.status === "verified" && factor.factor_type !== "totp"),
      };
    },
    async enrollTotp() {
      // Never replace an existing verified factor from a first-factor session.
      const { data: factors, error: listError } = await client.auth.mfa.listFactors();
      if (listError) throw listError;
      if (factors.all.some((factor) => factor.status === "verified")) throw { code: "mfa_existing_factor" };
      // Explicit setup restarts abandoned, unverified TOTP enrollment only.
      for (const factor of factors.all.filter((factor) => factor.status === "unverified" && factor.factor_type === "totp")) {
        const { error } = await client.auth.mfa.unenroll({ factorId: factor.id });
        if (error) throw error;
      }
      const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "AvailaRoom authenticator" });
      if (error) throw error;
      const qr = data.totp.qr_code;
      // Use an image-only data URI, never raw SVG markup or an external QR service.
      const qrCode = typeof qr === "string" && qr.length <= 65536 && /^data:image\/svg\+xml(?:;utf-8|;charset=utf-8|;base64)?,/i.test(qr) ? qr : undefined;
      return { factorId: data.id, setupKey: data.totp.secret, qrCode };
    },
    async verifyTotp(factorId, code) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
    },
    async exchangeCode(code) {
      // The public SDK response type does not expose its internal redirectType.
      // Observe the documented PASSWORD_RECOVERY event and match its exact session.
      // Never grant recovery mode based on the URL or an unrelated auth event.
      let recoveryToken: string | undefined;
      const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") recoveryToken = session?.access_token;
      });
      try {
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error) throw error;
        return recoveryToken && data.session?.access_token === recoveryToken ? "recovery" : "signin";
      } finally {
        subscription.unsubscribe();
        recoveryToken = undefined;
      }
    },
    async signInWithPasskey() {
      if (!window.isSecureContext || !window.PublicKeyCredential) throw { code: "passkey_unsupported" };
      const { error } = await client.auth.signInWithPasskey();
      if (error) throw error;
    },
    async registerPasskey() {
      if (!window.isSecureContext || !window.PublicKeyCredential) throw { code: "passkey_unsupported" };
      const { error } = await client.auth.registerPasskey();
      if (error) throw error;
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async oauthUrl(provider, redirectTo) {
      const { data, error } = await client.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          ...(provider === "azure" ? { scopes: "email" } : {}),
        },
      });
      if (error) throw error;
      if (!data.url) throw { code: "bad_oauth_callback" };
      return data.url;
    },
    async requestReset(email, redirectTo) {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
    },
    clearLocalSession() {
      // signOut({ scope: "local" }) owns SDK cleanup, refresh-race protection,
      // and cross-tab notifications. These removals are a best-effort fallback.
      // Keep the SDK's automatic browser visibility/refresh lifecycle intact.
      try {
        window.localStorage.removeItem(storageKey);
        window.localStorage.removeItem(`${storageKey}-code-verifier`);
        window.localStorage.removeItem(`${storageKey}-user`);
      } catch {
        // UI is still locked locally if browser storage is unavailable.
      }
    },
    listen(callback) {
      const { data } = client.auth.onAuthStateChange((event) => {
        callback(event);
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
