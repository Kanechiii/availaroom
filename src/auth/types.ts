export type AppRole = "student" | "instructor" | "security" | "admin";
export type AuthUser = { id: string; email?: string; displayName?: string };
export type Membership = { user_id: string; role: AppRole; status: "active" | "suspended" };
export type AuthStatus =
  | "loading"
  | "signed-out"
  | "checking-access"
  | "active"
  | "pending"
  | "mfa-required"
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

export type MfaFactor = { id: string; name: string };
export type MfaOptions = { totp: MfaFactor[]; otherVerified: boolean };
export type MfaEnrollment = { factorId: string; setupKey: string };

export function requiresStaffMfa(role: AppRole): boolean {
  return role === "security" || role === "admin";
}

// Keep provider/session secrets outside shared React state. This port is also used by deterministic tests.
export type AuthGateway = {
  getUser(): Promise<AuthUser | null>;
  getMembership(userId: string): Promise<Membership | null>;
  getAssuranceLevel(): Promise<"aal1" | "aal2" | null>;
  getMfaOptions(): Promise<MfaOptions>;
  enrollTotp(): Promise<MfaEnrollment>;
  verifyTotp(factorId: string, code: string): Promise<void>;
  exchangeCode(code: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  oauthUrl(provider: "google" | "azure", redirectTo: string): Promise<string>;
  requestReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  signOut(): Promise<void>;
  clearLocalSession(): void;
  listen(callback: (event: string) => void): () => void;
};
