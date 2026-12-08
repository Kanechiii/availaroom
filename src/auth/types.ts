export type AppRole = "student" | "instructor" | "security" | "admin";
export type AuthUser = { id: string; email?: string; displayName?: string };
export type Membership = { user_id: string; role: AppRole; status: "active" | "suspended" };
export type AuthStatus =
  | "loading"
  | "signed-out"
  | "checking-access"
  | "active"
  | "pending"
  | "suspended"
  | "error"
  | "recovery"
  | "unconfigured";
export type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  role: AppRole | null;
  error: string | null;
  notice: string | null;
  busy: boolean;
};

// Keep provider/session secrets outside React state. This port is also used by deterministic tests.
export type AuthGateway = {
  getUser(): Promise<AuthUser | null>;
  getMembership(userId: string): Promise<Membership | null>;
  exchangeCode(code: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  oauthUrl(provider: "google" | "azure", redirectTo: string): Promise<string>;
  requestReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  signOut(): Promise<void>;
  clearLocalSession(): void;
  listen(callback: (event: string) => void): () => void;
};
