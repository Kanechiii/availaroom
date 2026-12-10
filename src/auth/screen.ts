import type { AppRole, AuthState } from "./types";

export type AppScreen = "landing" | "login" | AppRole;
export type RequestedScreen = AppScreen | "auto";
export type ResolvedScreen = AppScreen | "transition";

// History is a presentation preference only; it can never grant a role.
export function initialAuthScreen(pathname: string, previousView: unknown): RequestedScreen {
  if (pathname === "/auth/callback" || pathname === "/auth/callback/") return "login";
  return previousView === "dashboard" ? "auto" : "landing";
}

// No protected view or approval panel is rendered until the initial verification resolves.
export function resolveAuthScreen(auth: AuthState, requested: RequestedScreen): ResolvedScreen {
  if (auth.status === "loading" || auth.status === "checking-access") return "transition";
  if (auth.status === "active" && auth.user && auth.role) {
    return requested === "landing" ? "landing" : auth.role;
  }
  if (
    (auth.status === "signed-out" || auth.status === "unconfigured") &&
    (requested === "auto" || requested === "landing") &&
    !auth.error &&
    !auth.notice
  ) return "landing";
  return "login";
}
