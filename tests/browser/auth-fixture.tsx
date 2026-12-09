// UI-only fixture. Imported only by the dedicated loopback browser test server.
// Never import this from application source or its normal Vite configuration.
import { createContext, useContext, useState, type ReactNode } from "react";
import type { AppRole, AuthState } from "../../src/auth/types";
import type { AuthController } from "../../src/auth/controller";

type ContextValue = AuthState & Pick<AuthController,
  "signInWithPassword" | "signInWithOAuth" | "requestPasswordReset" |
  "updatePassword" | "signOut" | "refreshAccess" | "getMfaOptions" | "enrollMfa" | "verifyMfa" | "signInWithPasskey" | "registerPasskey" | "changeAccountPassword">;
// Only this standalone browser-test fixture reads test case parameters.
const query = new URLSearchParams(window.location.search);
const requestedRole = query.get("fixtureRole");
const role: AppRole = requestedRole === "instructor" || requestedRole === "security" || requestedRole === "admin" ? requestedRole : "student";
const challenge = query.get("fixtureMfa") === "required";
const initial: AuthState = {
  status: challenge ? "mfa-required" : "active", role: challenge ? null : role, busy: false, error: null, notice: null,
  user: { id: "responsive-fixture", email: "student@example.test",
    displayName: "Alexandria Marie Del Rosario Long Test Name" },
};
const Context = createContext<ContextValue | null>(null);
export function AuthProvider({children}: {children: ReactNode}) {
  const [state, setState] = useState(initial);
  return <Context.Provider value={{
    ...state,
    signInWithPassword: async () => {},
    signInWithOAuth: async () => {},
    signInWithPasskey: async () => {},
    registerPasskey: async () => true,
    changeAccountPassword: async () => true,
    requestPasswordReset: async () => true,
    updatePassword: async () => false,
    refreshAccess: async () => {},
    getMfaOptions: async () => ({totp:[{id:"test-factor",name:"Test authenticator"}],otherVerified:false}),
    enrollMfa: async () => null,
    verifyMfa: async () => false,
    signOut: async () => setState({...initial, status:"signed-out", user:null, role:null}),
  }}>{children}</Context.Provider>;
}
export function useAuth() {
  const state = useContext(Context);
  if (!state) throw new Error("Missing browser fixture context");
  return state;
}
