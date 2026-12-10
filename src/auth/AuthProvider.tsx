import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { readAuthConfig } from "./config";
import { AuthController } from "./controller";
import { createAuthGateway } from "./supabase";
import type { AuthState } from "./types";
import type { OperationsGateway } from "../operations/model";

const config = readAuthConfig(import.meta.env, window.location.origin);
const gateway = config ? createAuthGateway(config) : null;
const store = new AuthController(gateway, config, {
  href: () => window.location.href,
  replace: (url) => window.history.replaceState(null, "", url),
  navigate: (url) => window.location.assign(url),
  online: () => navigator.onLine,
});

type AuthContextValue = AuthState & {operations:OperationsGateway|null; prototypePreview:boolean} &
  Pick<
    AuthController,
    | "signInWithPassword"
    | "signInWithOAuth"
    | "signInWithPasskey"
    | "registerPasskey"
    | "changeAccountPassword"
    | "requestPasswordReset"
    | "updatePassword"
    | "signOut"
    | "refreshAccess"
    | "getMfaOptions"
    | "enrollMfa"
    | "verifyMfa"
  >;
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    void store.start();
    let lastCheck = 0;
    const recheck = (event?: Event) => {
      const reconnect = event?.type === "online";
      const current = store.getSnapshot();
      if (
        !navigator.onLine ||
        (!reconnect && document.visibilityState !== "visible") ||
        (!current.user && current.status !== "error") ||
        current.busy ||
        current.status === "recovery" ||
        current.status === "mfa-required" ||
        current.status === "loading" ||
        current.status === "checking-access"
      )
        return;
      if (!reconnect && Date.now() - lastCheck < 30_000) return;
      lastCheck = Date.now();
      void store.refreshAccess(true);
    };
    window.addEventListener("focus", recheck);
    window.addEventListener("online", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      window.removeEventListener("online", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);
  return (
    <AuthContext.Provider
      value={{
        ...state,
        operations:gateway?.operations??null,
        prototypePreview:false, // Only the isolated browser-test provider enables previews.
        signInWithPassword: store.signInWithPassword,
        signInWithOAuth: store.signInWithOAuth,
        signInWithPasskey: store.signInWithPasskey,
        registerPasskey: store.registerPasskey,
        changeAccountPassword: store.changeAccountPassword,
        requestPasswordReset: store.requestPasswordReset,
        updatePassword: store.updatePassword,
        signOut: store.signOut,
        refreshAccess: store.refreshAccess,
        getMfaOptions: store.getMfaOptions,
        enrollMfa: store.enrollMfa,
        verifyMfa: store.verifyMfa,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("Authentication context is unavailable.");
  return auth;
}
