// Read-only, operator-run hosted Auth configuration preflight.
// This deliberately targets only the existing isolated staging project.
// Do not log, persist or upload the Management API response or access token.
import {pathToFileURL} from "node:url";
export const projectRef="rtljrgqwszfaoooawtld";
export const appOrigin="https://availaroom-staging.vercel.app";
export const managementUrl="https://api.supabase.com/v1/projects/"+projectRef+"/config/auth";
const requiredRedirects=[appOrigin+"/auth/callback",appOrigin+"/auth/callback?flow=recovery"];
const nonempty=v=>typeof v==="string"&&v.trim().length>0;
const positiveInteger=v=>Number.isSafeInteger(v)&&v>0;
const csv=v=>typeof v==="string"?v.split(",").map(x=>x.trim()).filter(Boolean):null;
const exactList=(value,expected)=>{
  const actual=csv(value);
  return actual!==null&&actual.length===expected.length&&new Set(actual).size===actual.length&&expected.every(x=>actual.includes(x));
};
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
class ProbeError extends Error {}
const fail=code=>{throw new ProbeError(code);};
export function evaluateAuthConfig(c){
  if(!object(c))fail("INVALID_CONFIG_RESPONSE");
  const checks=[];
  const require=(id,ok)=>checks.push({id,status:ok?"PASS":"BLOCKED"});
  const review=(id)=>checks.push({id,status:"REVIEW"});
  require("SITE_URL",c.site_url===appOrigin||c.site_url===appOrigin+"/");
  require("EXACT_REDIRECT_ALLOWLIST",exactList(c.uri_allow_list,requiredRedirects));
  require("EMAIL_PASSWORD_ENABLED",c.external_email_enabled===true);
  require("EMAIL_CONFIRMATION_REQUIRED",c.mailer_autoconfirm===false);
  require("UNVERIFIED_EMAIL_SIGNIN_DISABLED",c.mailer_allow_unverified_email_sign_ins===false);
  require("PASSWORD_LENGTH_POLICY",Number.isInteger(c.password_min_length)&&c.password_min_length>=12&&c.password_min_length<=128);
  require("ANONYMOUS_AUTH_DISABLED",c.external_anonymous_users_enabled===false);
  require("TOTP_ENROLL_AND_VERIFY",c.mfa_totp_enroll_enabled===true&&c.mfa_totp_verify_enabled===true);
  require("REFRESH_TOKEN_ROTATION",c.refresh_token_rotation_enabled===true);
  require("JWT_EXPIRY_POLICY",Number.isInteger(c.jwt_exp)&&c.jwt_exp>=300&&c.jwt_exp<=3600);
  require("INDEPENDENT_SESSIONS",c.sessions_single_per_user===false);
  // The current password and recovery forms do not submit CAPTCHA tokens.
  // Compatibility is NOT proof of protection against automated requests.
  require("CAPTCHA_FLOW_COMPATIBILITY",c.security_captcha_enabled===false);
  if(c.security_captcha_enabled===false)review("CAPTCHA_PROTECTION_NOT_ENABLED");
  else if(c.security_captcha_enabled===true)review("CAPTCHA_REQUIRES_CLIENT_INTEGRATION_AND_ACCEPTANCE");
  // Check documented Management API fields, not hardcoded traffic budgets.
  // Shared campus IPs and custom SMTP capacity require an operator review.
  for(const [id,field] of [
    ["EMAIL_RATE_LIMIT_CONFIGURED","rate_limit_email_sent"],
    ["OTP_RATE_LIMIT_CONFIGURED","rate_limit_otp"],
    ["VERIFY_RATE_LIMIT_CONFIGURED","rate_limit_verify"],
    ["TOKEN_RATE_LIMIT_CONFIGURED","rate_limit_token_refresh"],
  ])require(id,positiveInteger(c[field]));
  review("REVIEW_RATE_LIMIT_CAPACITY_AND_LIVE_ENFORCEMENT");
  const reuse=c.security_refresh_token_reuse_interval;
  require("REFRESH_TOKEN_REUSE_INTERVAL_CONFIGURED",Number.isSafeInteger(reuse)&&reuse>=0);
  if(reuse!==10)review("REFRESH_TOKEN_REUSE_INTERVAL_DIFFERS_FROM_RECOMMENDED_DEFAULT");
  require("GOOGLE_PROVIDER_CONFIGURED",c.external_google_enabled===true&&nonempty(c.external_google_client_id)&&c.external_google_skip_nonce_check===false&&c.external_google_email_optional===false);
  require("MICROSOFT_PROVIDER_CONFIGURED",c.external_azure_enabled===true&&nonempty(c.external_azure_client_id)&&c.external_azure_email_optional===false);
  require("MICROSOFT_SINGLE_TENANT_URL",typeof c.external_azure_url==="string"&&/^https:\/\/login\.microsoftonline\.com\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i.test(c.external_azure_url));
  require("PASSKEY_ENABLED",c.passkey_enabled===true);
  require("PASSKEY_RELYING_PARTY",c.webauthn_rp_id===new URL(appOrigin).hostname&&nonempty(c.webauthn_rp_display_name)&&exactList(c.webauthn_rp_origins,[appOrigin]));
  const smtpPort=typeof c.smtp_port==="string"&&/^[0-9]+$/.test(c.smtp_port)?Number(c.smtp_port):c.smtp_port;
  require("CUSTOM_SMTP_CONFIGURED",nonempty(c.smtp_host)&&nonempty(c.smtp_admin_email)&&Number.isInteger(smtpPort)&&smtpPort>=1&&smtpPort<=65535);
  // Enabled flags are not proof of provider credentials, audience, delivery,
  // session revocation, actual WebAuthn or authenticated application access.
  if(c.disable_signup===true)review("SIGNUP_DISABLED_VERIFY_FIRST_TIME_OAUTH_POLICY");
  else if(c.disable_signup===false)review("SIGNUP_ENABLED_VERIFY_AUDIENCE_AND_ONBOARDING");
  else review("SIGNUP_POLICY_UNKNOWN");
  if(c.password_hibp_enabled===true)require("LEAKED_PASSWORD_PROTECTION",true);
  else review("LEAKED_PASSWORD_PROTECTION_PLAN_AND_POLICY");
  review("VERIFY_INSTITUTIONAL_TENANT_AND_GOOGLE_TEST_AUDIENCE");
  review("LIVE_PASSWORD_TOTP_OAUTH_PASSKEY_SMTP_AND_SESSION_ACCEPTANCE");
  return {projectRef,appOrigin,ok:checks.every(x=>x.status!=="BLOCKED"),checks};
}
export async function checkHostedAuth(token,fetcher=fetch){
  if(typeof token!=="string"||!token||token.length>4096||/\s/.test(token)||/^sb_(?:publishable|secret)_/.test(token))fail("MANAGEMENT_ACCESS_TOKEN_REQUIRED");
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
    const response=await fetcher(managementUrl,{
      method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      credentials:"omit",redirect:"error",cache:"no-store",signal:controller.signal
    });
    if(response.status!==200){
      fail([401,403].includes(response.status)?"MANAGEMENT_ACCESS_DENIED":response.status===429?"MANAGEMENT_RATE_LIMITED":"MANAGEMENT_HTTP_ERROR");
    }
    if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type")??"")||!response.body)fail("INVALID_CONFIG_RESPONSE");
    const limit=1024*1024;
    if(Number(response.headers.get("content-length"))>limit)fail("CONFIG_RESPONSE_TOO_LARGE");
    const reader=response.body.getReader();const chunks=[];let size=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>limit)fail("CONFIG_RESPONSE_TOO_LARGE");
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
    let config;
    try{config=JSON.parse(Buffer.concat(chunks).toString("utf8"));}
    catch{fail("INVALID_CONFIG_RESPONSE");}
    return evaluateAuthConfig(config);
  }catch(error){
    if(error instanceof ProbeError)throw error;
    fail(controller.signal.aborted?"MANAGEMENT_TIMEOUT":"MANAGEMENT_NETWORK_OR_REDIRECT");
  }finally{clearTimeout(timer);controller.abort();}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==2||process.env.NODE_TLS_REJECT_UNAUTHORIZED==="0")fail("UNSAFE_INVOCATION");
    const report=await checkHostedAuth(process.env.SUPABASE_ACCESS_TOKEN);
    for(const check of report.checks)console.log(check.status+" "+check.id);
    console.log(report.ok?"PASS hosted Auth configuration preflight; live acceptance still required.":"BLOCKED hosted Auth configuration preflight; correct flagged settings before acceptance.");
    process.exitCode=report.ok?0:1;
  }catch(error){
    // Never print response bodies, headers, stack traces or credential values.
    console.error("BLOCKED "+(error instanceof ProbeError?error.message:"AUTH_PREFLIGHT_FAILED"));
    process.exitCode=1;
  }
}
