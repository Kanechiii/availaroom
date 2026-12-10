// UI-only fixture. Imported only by the dedicated loopback browser test server.
// Never import this from application source or its normal Vite configuration.
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import type { AppRole, AuthState } from "../../src/auth/types";
import type { AuthController } from "../../src/auth/controller";
import type { OperationsGateway } from "../../src/operations/model";
import { createFixtureOperations } from "./operations-fixture";
import { authenticatorQrImage } from "../../src/auth/qrImage";

type ContextValue = AuthState & {operations:OperationsGateway|null;prototypePreview:boolean} & Pick<AuthController,
  "signInWithPassword" | "signInWithOAuth" | "requestPasswordReset" |
  "updatePassword" | "signOut" | "refreshAccess" | "getMfaOptions" | "enrollMfa" | "verifyMfa" | "signInWithPasskey" | "registerPasskey" | "changeAccountPassword">;
// Only this standalone browser-test fixture reads test case parameters.
const query = new URLSearchParams(window.location.search);
const requestedRole = query.get("fixtureRole");
const role: AppRole = requestedRole === "instructor" || requestedRole === "security" || requestedRole === "admin" ? requestedRole : "student";
const challenge = query.get("fixtureMfa") === "required";
const enrollment = challenge && query.get("fixtureEnrollment") === "new";
const recovery = query.get("fixtureRecovery") === "1";
const notice = query.get("fixtureNotice") === "password";
const slow = query.get("fixturePending") === "1";
const redirect = query.get("fixtureRedirect") === "1";
const signedOut = notice || query.get("fixtureLogin") === "1";
const live = query.get("fixtureLive")==="1";
const operations = live?createFixtureOperations(role,query.get("fixtureOpsCase")??"default"):null;
const initial: AuthState = {
  status: signedOut ? "signed-out" : challenge ? "mfa-required" : recovery ? "recovery" : "active",
  role: signedOut || challenge || recovery ? null : role, busy: false, error: null,
  notice: notice ? "Password updated. Please sign in with your new password." : null,
  user: signedOut ? null : { id: "responsive-fixture", email: "student@example.test",
    displayName: "Alexandria Marie Del Rosario Long Test Name" },
};
// Role fixtures represent an already-open dashboard unless Home is under test.
if(initial.status === "active" && query.get("fixtureHome") !== "1") {
  window.history.replaceState({ ...window.history.state, availaroomView: "dashboard" }, "");
}
// Actual QR pattern for the text "AvailaRoom UI preview only". It contains
// no otpauth URI, credential, real account or authenticator secret.
const previewMatrix=["1fdb87f","1055141","175ca5d","174a95d","175dd5d","1049141","1fd557f","da00","13f6697","1787634","4f4221","182957e","2e32e9","1b05b16","1e54757","153d16f","1174fff","1011b","1fd3d5d","1054d18","17537f8","1756fc7","1747b73","104855f","1fd9175"];
const previewSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" shape-rendering="crispEdges"><rect width="33" height="33" fill="white"/><path fill="#000" d="'+previewMatrix.map((row,y)=>Number.parseInt(row,16).toString(2).padStart(25,"0").split("").map((bit,x)=>bit==="1"?"M"+(x+4)+" "+(y+4)+"h1v1h-1z":"").join("")).join("")+'"/></svg>';
const Context = createContext<ContextValue | null>(null);
export function AuthProvider({children}: {children: ReactNode}) {
  const [state, setState] = useState(initial);
  const lookupAttempts = useRef(0);
  const simulatePending = async (error: string) => {
    if (!slow) return;
    setState(prev => ({...prev,busy:true,error:null}));
    await new Promise(resolve => window.setTimeout(resolve, 2000));
    setState(prev => ({...prev,busy:false,error}));
  };
  return <Context.Provider value={{
    ...state,
    operations,
    prototypePreview:!live,
    signInWithPassword: async () => simulatePending("Test sign-in declined. Try again."),
    signInWithOAuth: async () => {
      if (redirect) return true;
      await simulatePending("Test provider declined. Try again.");
      return false;
    },
    signInWithPasskey: async () => simulatePending("Test passkey declined. Try again."),
    registerPasskey: async () => true,
    changeAccountPassword: async () => true,
    requestPasswordReset: async () => true,
    // Never simulate a successful password change from browser-controlled
    // input. Success and revalidation are covered by the controller tests.
    updatePassword: async () => {
      await simulatePending("Test password update declined. Try again.");
      return false;
    },
    refreshAccess: async () => {},
    getMfaOptions: async () => {
      lookupAttempts.current++;
      if (query.get("fixtureLookup") === "fail" || (query.get("fixtureLookup") === "retry" && lookupAttempts.current === 1)) return null;
      return {totp:enrollment?[]:[{id:"test-factor",name:"Test authenticator"}],otherVerified:false};
    },
    // The isolated fixture always returns the same noncredential enrollment
    // object when called. URL-selected scenarios only choose which UI to render.
    enrollMfa: async () => ({
      factorId:"test-enrollment", setupKey:"FICTIONAL-KEY-FOR-LAYOUT-ONLY",
      // Harmless local image to test the QR slot, not a real scannable credential.
      qrCode:authenticatorQrImage("data:image/svg+xml;utf8,"+previewSvg)
    }),
    verifyMfa: async () => { await simulatePending("Test verification declined. Try again."); return false; },
    signOut: async () => setState({...initial, status:"signed-out", user:null, role:null}),
  }}>{children}</Context.Provider>;
}
export function useAuth() {
  const state = useContext(Context);
  if (!state) throw new Error("Missing browser fixture context");
  return state;
}
