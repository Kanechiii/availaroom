import type { AuthConfig } from "./config";
import { readCallback } from "./config";
import { errorCode, publicAuthError } from "./errors";
import type { AuthGateway, AuthState, Membership, MfaOptions, MfaEnrollment } from "./types";

const roles = new Set(["student", "instructor", "security", "admin"]);
function validMembership(value: Membership, userId: string) {
  return (
    value.user_id === userId &&
    roles.has(value.role) &&
    ["active", "suspended"].includes(value.status)
  );
}

export class AuthController {
  private state: AuthState;
  private listeners = new Set<() => void>();
  private startPromise: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;
  private epoch = 0;
  private booting = true;
  private recovery = false;
  private locallySignedOut = false;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private gateway: AuthGateway | null,
    private config: AuthConfig | null,
    private browser: { href(): string; replace(url: string): void; navigate(url: string): void; online?(): boolean },
  ) {
    this.state = {
      status: gateway && config ? "loading" : "unconfigured",
      user: null,
      role: null,
      error: null,
      notice: null,
      busy: false,
    };
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(next: Partial<AuthState>) {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((listener) => listener());
  }

  // A shared promise makes the single-use PKCE exchange safe under React StrictMode.
  start = (): Promise<void> => (this.startPromise ??= this.initialize());
  private async initialize() {
    if (!this.gateway || !this.config) return;
    this.unsubscribe = this.gateway.listen((event) => {
      if (event === "SIGNED_OUT") {
        ++this.epoch;
        this.recovery = false;
        if (this.refreshTimer) clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        this.set({ status: "signed-out", user: null, role: null });
        return;
      }
      // Do not call/await Supabase inside its auth callback: it can hold an auth lock.
      if (this.booting || this.state.busy || this.locallySignedOut ||
          (this.state.status === "mfa-required" && event === "TOKEN_REFRESHED")) return;
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = setTimeout(() => {
        void this.refreshAccess(true);
      }, 0);
    });
    try {
      const callback = readCallback(this.browser.href(), this.config);
      if (callback) {
        // The URL is untrusted. Only the SDK's actual PKCE recovery flow may
        // grant the password-reset screen, never a caller-supplied query flag.
        this.browser.replace(this.config.appUrl);
        if (callback.error) throw { code: callback.error };
        if (callback.hasImplicitToken) throw { code: "bad_code_verifier" };
        if (!callback.code) throw { code: "flow_state_not_found" };
        this.recovery = (await this.gateway.exchangeCode(callback.code)) === "recovery";
        if (callback.recovery && !this.recovery) throw { code: "flow_state_not_found" };
      }
      await this.refreshAccess();
    } catch (error) {
      this.locallySignedOut = true;
      this.gateway.clearLocalSession();
      this.set({ status: "signed-out", user: null, role: null, error: publicAuthError(error) });
    } finally {
      this.booting = false;
    }
  }

  refreshAccess = async (background = false): Promise<void> => {
    if (!this.gateway || this.locallySignedOut) return;
    // Offline operations are already read-only. Do not abandon a verified
    // session just because a background auth refresh cannot reach the server.
    // SIGNED_OUT still clears access immediately; reconnect rechecks access.
    if (background && this.state.status === "active" && this.browser.online?.() === false) return;
    const version = ++this.epoch;
    const previousUserId = this.state.user?.id;
    const keepActiveUi = this.state.status === "active" && !!previousUserId && !!this.state.role;
    // During a user-initiated verification/update, keep the existing blocked
    // panel mounted while rechecking the same identity. No role is granted.
    const keepChallengeUi = this.state.busy && !!previousUserId && (this.state.status === "mfa-required" || (this.state.status === "recovery" && this.recovery));
    const keepUi = keepActiveUi || keepChallengeUi;
    // A background check preserves the current screen while it verifies the same
    // user. This is UI continuity, not authorization: RLS checks every data request.
    // Initial load and account changes stay blocked until membership is verified.
    this.set(
      keepUi ? { error: null } : { status: "checking-access", role: null, error: null },
    );
    try {
      // getUser verifies the current identity with Auth; RLS independently checks the API token.
      const user = await this.gateway.getUser();
      if (version !== this.epoch) return;
      if (!user) {
        this.set({ status: "signed-out", user: null, role: null });
        return;
      }
      this.set(
        keepUi && user.id === previousUserId
          ? { user }
          : { user, status: "checking-access", role: null },
      );
      if (this.recovery) {
        // A recovery email can establish a first factor, but must not bypass
        // an authenticator that was already enrolled on this account.
        const assurance = await this.gateway.getAssuranceLevel();
        if (version !== this.epoch) return;
        if (assurance !== "aal2") {
          const options = await this.gateway.getMfaOptions();
          if (version !== this.epoch) return;
          if (options.totp.length || options.otherVerified) {
            this.set({ status: "mfa-required", role: null });
            return;
          }
        }
        this.set({ status: "recovery", role: null });
        return;
      }
      const membership = await this.gateway.getMembership(user.id);
      if (version !== this.epoch) return;
      if (!membership) this.set({ status: "pending", role: null });
      else if (!validMembership(membership, user.id)) throw { code: "invalid_membership" };
      else if (membership.status === "suspended") this.set({ status: "suspended", role: null });
      else {
        // Mandatory TOTP for every approved role, independent of the first factor.
        if (this.state.role !== membership.role && !(keepChallengeUi && user.id === previousUserId)) this.set({ status: "checking-access", role: null });
        const assurance = await this.gateway.getAssuranceLevel();
        if (version !== this.epoch) return;
        if (assurance !== "aal2") {
          this.set({ status: "mfa-required", role: null });
          return;
        }
        this.set({ status: "active", role: membership.role });
      }
    } catch (error) {
      if (version !== this.epoch) return;
      if (
        [
          "AuthSessionMissingError",
          "session_not_found",
          "refresh_token_not_found",
          "refresh_token_already_used",
        ].includes(errorCode(error))
      ) {
        this.set({ status: "signed-out", user: null, role: null, error: publicAuthError(error) });
      } else
        this.set({
          status: "error",
          role: null,
          error: publicAuthError(
            error,
            "We could not verify your access. Try again or contact your administrator.",
          ),
        });
    }
  };

  private async action(work: () => Promise<void>): Promise<boolean> {
    if (!this.gateway || !this.config || this.state.busy || this.booting) return false;
    this.set({ busy: true, error: null, notice: null });
    try {
      await work();
      return true;
    } catch (error) {
      this.set({ error: publicAuthError(error) });
      return false;
    } finally {
      this.set({ busy: false });
    }
  }

  signInWithPassword = async (email: string, password: string): Promise<void> => {
    await this.action(async () => {
      this.locallySignedOut = false;
      this.recovery = false;
      ++this.epoch;
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
      this.set({ status: "signed-out", user: null, role: null });
      await this.gateway!.signIn(email.trim(), password);
      await this.refreshAccess();
    });
  };

  signInWithPasskey = async (): Promise<void> => {
    if (this.state.user || !["signed-out","error"].includes(this.state.status)) return;
    await this.action(async () => {
      this.locallySignedOut = false;
      this.recovery = false;
      ++this.epoch;
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
      this.set({ status: "signed-out", user: null, role: null });
      await this.gateway!.signInWithPasskey();
      await this.refreshAccess();
    });
  };

  // Fresh identity, membership and TOTP assurance are checked again before
  // adding a credential; neither the URL nor editable profile data grants it.
  private async verifyActiveAccount(userId: string) {
    await this.refreshAccess();
    if (this.state.status !== "active" || this.state.user?.id !== userId || !this.state.role) {
      throw { code: "session_not_found" };
    }
  }

  registerPasskey = async (): Promise<boolean> => {
    const userId = this.state.status === "active" ? this.state.user?.id : undefined;
    if (!userId) return false;
    return this.action(async () => {
      await this.verifyActiveAccount(userId);
      await this.gateway!.registerPasskey();
      if (this.state.user?.id === userId && this.state.status === "active") {
        this.set({ notice: "Passkey added. You can use it on your next sign-in." });
      }
    });
  };

  changeAccountPassword = async (password: string): Promise<boolean> => {
    const userId = this.state.status === "active" ? this.state.user?.id : undefined;
    if (!userId) return false;
    return this.action(async () => {
      if (password.length < 12 || password.length > 128) throw { code: "weak_password" };
      await this.verifyActiveAccount(userId);
      await this.gateway!.updatePassword(password);
      await this.finishPasswordChange();
    });
  };

  // A successful result means navigation was initiated, not that login is
  // complete. The UI can retain its pending state until the browser leaves.
  signInWithOAuth = async (provider: "google" | "azure"): Promise<boolean> => {
    return this.action(async () => {
      this.recovery = false;
      ++this.epoch;
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
      this.set({ status: "signed-out", user: null, role: null });
      const url = new URL(await this.gateway!.oauthUrl(provider, this.config!.callbackUrl));
      if (url.origin !== this.config!.supabaseUrl || url.pathname !== "/auth/v1/authorize")
        throw { code: "bad_oauth_callback" };
      // No caller-controlled return/next URL is accepted.
      this.browser.navigate(url.href);
    });
  };

  private mfaUserId = () => this.state.status === "mfa-required" ? this.state.user?.id : undefined;

  getMfaOptions = async (): Promise<MfaOptions | null> => {
    const userId = this.mfaUserId();
    if (!userId) return null;
    let options: MfaOptions | null = null;
    await this.action(async () => {
      const result = await this.gateway!.getMfaOptions();
      if (this.mfaUserId() === userId) options = result;
    });
    return options;
  };

  enrollMfa = async (): Promise<MfaEnrollment | null> => {
    const userId = this.mfaUserId();
    if (!userId) return null;
    let enrollment: MfaEnrollment | null = null;
    await this.action(async () => {
      const result = await this.gateway!.enrollTotp();
      if (this.mfaUserId() === userId) enrollment = result;
    });
    return enrollment;
  };

  verifyMfa = async (factorId: string, code: string): Promise<boolean> => {
    const userId = this.mfaUserId();
    if (!userId) return false;
    const verified = await this.action(async () => {
      if (!factorId || !/^\d{6}$/.test(code)) throw { code: "mfa_invalid_code" };
      await this.gateway!.verifyTotp(factorId, code);
      if (this.mfaUserId() !== userId) return;
      // Never unlock from a successful challenge alone. Revalidate identity,
      // database membership and the actual session assurance level.
      await this.refreshAccess();
      if (this.state.status === "mfa-required") throw { code: "mfa_not_verified" };
    });
    return verified && (this.state.status === "active" || this.state.status === "recovery") && this.state.user?.id === userId;
  };

  requestPasswordReset = async (email: string): Promise<boolean> =>
    this.action(async () => {
      if (this.state.user || !["signed-out","error"].includes(this.state.status)) throw { code: "session_not_found" };
      try {
        await this.gateway!.requestReset(email.trim(), `${this.config!.callbackUrl}?flow=recovery`);
      } catch (error) {
        if (errorCode(error) !== "user_not_found") throw error;
      }
    });

  updatePassword = async (password: string): Promise<boolean> =>
    this.action(async () => {
      if (this.state.status !== "recovery" || !this.state.user) throw { code: "session_not_found" };
      if (password.length < 12 || password.length > 128) throw { code: "weak_password" };
      const userId = this.state.user.id;
      await this.refreshAccess();
      if (this.state.status !== "recovery" || this.state.user?.id !== userId) throw { code: "session_not_found" };
      await this.gateway!.updatePassword(password);
      await this.finishPasswordChange();
    });

  private async finishPasswordChange() {
    try {
      await this.performSignOut();
    } catch {
      this.set({
        error: "Signed out in this browser. Server session revocation could not be confirmed; reconnect before signing in again.",
      });
    }
    this.set({ notice: "Password updated. Please sign in with your new password." });
  }

  private async performSignOut() {
    this.locallySignedOut = true;
    this.recovery = false;
    ++this.epoch; // Late membership responses cannot restore a logged-out user's dashboard.
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.set({ status: "signed-out", user: null, role: null });
    try {
      await this.gateway!.signOut();
    } finally {
      this.gateway!.clearLocalSession();
      if (this.config) this.browser.replace(this.config.appUrl);
    }
  }

  signOut = async (): Promise<void> => {
    if (!this.gateway || this.state.busy) return;
    this.set({ busy: true, error: null, notice: null });
    try {
      await this.performSignOut();
    } catch {
      this.set({
        error:
          "Signed out in this browser. Server session revocation could not be confirmed; reconnect before signing in again.",
      });
    } finally {
      this.set({ busy: false });
    }
  };

  dispose = () => {
    ++this.epoch;
    this.unsubscribe?.();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.listeners.clear();
  };
}
