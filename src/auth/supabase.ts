import { createClient } from "@supabase/supabase-js";
import type { AuthConfig } from "./config";
import type { Database } from "./database.types";
import { errorCode } from "./errors";
import { providerDisplayName } from "./displayName";
import type { AuthGateway } from "./types";

export function createAuthGateway(config: AuthConfig): AuthGateway {
  // Namespace storage per project so development and production sessions do not collide.
  const storageKey = `availaroom-${new URL(config.supabaseUrl).origin}-auth`;
  const client = createClient<Database>(config.supabaseUrl, config.publishableKey, {
    auth: {
      flowType: "pkce",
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
    async exchangeCode(code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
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
