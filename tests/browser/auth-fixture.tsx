// UI-only fixture. Imported only by the dedicated loopback browser test server.
// Never import this from application source or its normal Vite configuration.
import { createContext, useContext, useState, type ReactNode } from "react";
import type { AuthState } from "../../src/auth/types";
import type { AuthController } from "../../src/auth/controller";

type ContextValue = AuthState & Pick<AuthController,
  "signInWithPassword" | "signInWithOAuth" | "requestPasswordReset" |
  "updatePassword" | "signOut" | "refreshAccess">;
const initial: AuthState = {
  status: "active", role: "student", busy: false, error: null, notice: null,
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
    requestPasswordReset: async () => false,
    updatePassword: async () => false,
    refreshAccess: async () => {},
    signOut: async () => setState({...initial, status:"signed-out", user:null, role:null}),
  }}>{children}</Context.Provider>;
}
export function useAuth() {
  const state = useContext(Context);
  if (!state) throw new Error("Missing browser fixture context");
  return state;
}
