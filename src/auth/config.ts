export type AuthConfig = {
  supabaseUrl: string;
  publishableKey: string;
  appUrl: string;
  callbackUrl: string;
};

export function readAuthConfig(env: Record<string, unknown>, origin: string): AuthConfig | null {
  const supabaseUrl = String(env.VITE_SUPABASE_URL ?? "").trim();
  const publishableKey = String(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  const appUrl = String(env.VITE_APP_URL ?? "").trim();
  if (!supabaseUrl || !publishableKey || !appUrl) return null;
  try {
    const api = new URL(supabaseUrl);
    const app = new URL(appUrl);
    const local = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (api.protocol !== "https:" && !(api.protocol === "http:" && local(api))) return null;
    if (app.protocol !== "https:" && !(app.protocol === "http:" && local(app))) return null;
    if (api.username || api.password || api.search || api.hash || api.pathname !== "/") return null;
    if (app.username || app.password || app.search || app.hash || app.origin !== origin)
      return null;
    // Accept only the public key family. Secrets must never be put into a VITE_* variable.
    if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) return null;
    if (!app.pathname.endsWith("/")) app.pathname += "/";
    return {
      supabaseUrl: api.origin,
      publishableKey,
      appUrl: app.href,
      callbackUrl: new URL("auth/callback", app).href,
    };
  } catch {
    return null;
  }
}

export function readCallback(urlString: string, config: AuthConfig) {
  const url = new URL(urlString);
  if (
    url.origin !== new URL(config.callbackUrl).origin ||
    url.pathname !== new URL(config.callbackUrl).pathname
  ) {
    return null;
  }
  const hash = new URLSearchParams(url.hash.slice(1));
  const recovery = url.searchParams.get("flow") === "recovery";
  return {
    code: url.searchParams.get("code"),
    error:
      url.searchParams.get("error_code") ??
      url.searchParams.get("error") ??
      hash.get("error_code") ??
      hash.get("error"),
    // Implicit bearer tokens are intentionally not accepted by this PKCE-only callback.
    hasImplicitToken: hash.has("access_token") || hash.has("refresh_token"),
    recovery,
    cleanUrl: recovery ? `${config.callbackUrl}?flow=recovery` : config.appUrl,
  };
}
