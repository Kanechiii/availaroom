import test from "node:test";
import assert from "node:assert/strict";
import {evaluateAuthConfig,checkHostedAuth,appOrigin,projectRef,managementUrl} from "./check-staging-auth.mjs";
const good={
  site_url:appOrigin+"/",uri_allow_list:appOrigin+"/auth/callback,"+appOrigin+"/auth/callback?flow=recovery",
  external_email_enabled:true,mailer_autoconfirm:false,mailer_allow_unverified_email_sign_ins:false,password_min_length:12,
  external_anonymous_users_enabled:false,mfa_totp_enroll_enabled:true,mfa_totp_verify_enabled:true,
  refresh_token_rotation_enabled:true,jwt_exp:3600,sessions_single_per_user:false,security_captcha_enabled:false,
  rate_limit_email_sent:30,rate_limit_otp:360,rate_limit_verify:360,rate_limit_token_refresh:1800,
  security_refresh_token_reuse_interval:10,
  external_google_enabled:true,external_google_client_id:"fixture-client",external_google_skip_nonce_check:false,external_google_email_optional:false,
  external_azure_enabled:true,external_azure_client_id:"fixture-azure",external_azure_email_optional:false,
  external_azure_url:"https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc",
  passkey_enabled:true,webauthn_rp_id:"availaroom-staging.vercel.app",webauthn_rp_display_name:"AvailaRoom Staging",webauthn_rp_origins:appOrigin,
  smtp_host:"smtp.example.invalid",smtp_admin_email:"sender@example.invalid",smtp_port:"587",
  disable_signup:false,password_hibp_enabled:false,
  external_google_secret:"never-output-fixture-value",smtp_pass:"never-output-smtp-value"
};
const result=(patch)=>evaluateAuthConfig({...good,...patch});
const status=(r,id)=>r.checks.find(x=>x.id===id)?.status;
test("complete configuration is accepted but live acceptance and onboarding remain review gates",()=>{
  const r=result({});
  assert.equal(r.ok,true);assert.equal(r.projectRef,projectRef);
  assert.equal(status(r,"LIVE_PASSWORD_TOTP_OAUTH_PASSKEY_SMTP_AND_SESSION_ACCEPTANCE"),"REVIEW");
  assert.equal(status(r,"SIGNUP_ENABLED_VERIFY_AUDIENCE_AND_ONBOARDING"),"REVIEW");
  assert.equal(status(result({disable_signup:true}),"SIGNUP_DISABLED_VERIFY_FIRST_TIME_OAUTH_POLICY"),"REVIEW");
  assert(!JSON.stringify(r).includes("never-output"));assert(!JSON.stringify(r).includes("sender@example.invalid"));
});
test("redirect list is exact, not wildcard, prefix or other host",()=>{
  for(const patch of [
    {site_url:"https://other.example.invalid/"},{uri_allow_list:appOrigin+"/auth/**"},
    {uri_allow_list:appOrigin+"/auth/callback"},{uri_allow_list:good.uri_allow_list+",https://other.example.invalid/auth/callback"},
    {uri_allow_list:good.uri_allow_list+","+appOrigin+"/auth/callback"},{uri_allow_list:null}
  ])assert.equal(result(patch).ok,false);
  assert.equal(result({site_url:appOrigin,uri_allow_list:good.uri_allow_list.split(",").reverse().join(", ")}).ok,true);
});
test("security and session controls fail closed for missing, unsafe or wrong types",()=>{
  for(const [id,patch] of [
    ["EMAIL_PASSWORD_ENABLED",{external_email_enabled:false}],
    ["EMAIL_CONFIRMATION_REQUIRED",{mailer_autoconfirm:true}],
    ["UNVERIFIED_EMAIL_SIGNIN_DISABLED",{mailer_allow_unverified_email_sign_ins:undefined}],
    ["PASSWORD_LENGTH_POLICY",{password_min_length:8}],
    ["PASSWORD_LENGTH_POLICY",{password_min_length:"12"}],
    ["ANONYMOUS_AUTH_DISABLED",{external_anonymous_users_enabled:true}],
    ["TOTP_ENROLL_AND_VERIFY",{mfa_totp_verify_enabled:false}],
    ["REFRESH_TOKEN_ROTATION",{refresh_token_rotation_enabled:false}],
    ["JWT_EXPIRY_POLICY",{jwt_exp:86400}],
    ["INDEPENDENT_SESSIONS",{sessions_single_per_user:true}],
    ["CAPTCHA_FLOW_COMPATIBILITY",{security_captcha_enabled:true}]
  ]){const r=result(patch);assert.equal(r.ok,false);assert.equal(status(r,id),"BLOCKED");}
});
test("rate-limit settings must be positive safe integers and require capacity review",()=>{
  const entries=[
    ["EMAIL_RATE_LIMIT_CONFIGURED","rate_limit_email_sent"],
    ["OTP_RATE_LIMIT_CONFIGURED","rate_limit_otp"],
    ["VERIFY_RATE_LIMIT_CONFIGURED","rate_limit_verify"],
    ["TOKEN_RATE_LIMIT_CONFIGURED","rate_limit_token_refresh"]
  ];
  for(const [id,field] of entries){
    assert.equal(status(result({}),id),"PASS");
    for(const value of [undefined,null,0,-1,1.5,"30",true,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
      const report=result({[field]:value});
      assert.equal(status(report,id),"BLOCKED");
      assert.equal(report.ok,false);
    }
  }
  assert.equal(status(result({}),"REVIEW_RATE_LIMIT_CAPACITY_AND_LIVE_ENFORCEMENT"),"REVIEW");
});
test("disabled CAPTCHA is compatibility only and enabled CAPTCHA requires a client rollout",()=>{
  const disabled=result({});
  assert.equal(status(disabled,"CAPTCHA_FLOW_COMPATIBILITY"),"PASS");
  assert.equal(status(disabled,"CAPTCHA_PROTECTION_NOT_ENABLED"),"REVIEW");
  const enabled=result({security_captcha_enabled:true});
  assert.equal(enabled.ok,false);
  assert.equal(status(enabled,"CAPTCHA_FLOW_COMPATIBILITY"),"BLOCKED");
  assert.equal(status(enabled,"CAPTCHA_REQUIRES_CLIENT_INTEGRATION_AND_ACCEPTANCE"),"REVIEW");
  assert.equal(result({security_captcha_enabled:null}).ok,false);
});
test("refresh token reuse configuration is typed and nondefault values require review",()=>{
  assert.equal(status(result({}),"REFRESH_TOKEN_REUSE_INTERVAL_CONFIGURED"),"PASS");
  assert.equal(status(result({}),"REFRESH_TOKEN_REUSE_INTERVAL_DIFFERS_FROM_RECOMMENDED_DEFAULT"),undefined);
  for(const value of [undefined,null,-1,"10",1.5,Infinity]){
    assert.equal(status(result({security_refresh_token_reuse_interval:value}),"REFRESH_TOKEN_REUSE_INTERVAL_CONFIGURED"),"BLOCKED");
  }
  for(const value of [0,60]){
    const r=result({security_refresh_token_reuse_interval:value});
    assert.equal(r.ok,true);
    assert.equal(status(r,"REFRESH_TOKEN_REUSE_INTERVAL_DIFFERS_FROM_RECOMMENDED_DEFAULT"),"REVIEW");
  }
});
test("providers, single tenant, passkey origin and SMTP are independently checked",()=>{
  for(const [id,patch] of [
    ["GOOGLE_PROVIDER_CONFIGURED",{external_google_enabled:false}],
    ["GOOGLE_PROVIDER_CONFIGURED",{external_google_skip_nonce_check:true}],
    ["MICROSOFT_PROVIDER_CONFIGURED",{external_azure_email_optional:true}],
    ["MICROSOFT_SINGLE_TENANT_URL",{external_azure_url:"https://login.microsoftonline.com/common"}],
    ["MICROSOFT_SINGLE_TENANT_URL",{external_azure_url:good.external_azure_url+"/other"}],
    ["PASSKEY_ENABLED",{passkey_enabled:false}],
    ["PASSKEY_RELYING_PARTY",{webauthn_rp_id:"vercel.app"}],
    ["PASSKEY_RELYING_PARTY",{webauthn_rp_origins:appOrigin+",https://other.example.invalid"}],
    ["CUSTOM_SMTP_CONFIGURED",{smtp_host:""}],["CUSTOM_SMTP_CONFIGURED",{smtp_port:0}]
  ]){const r=result(patch);assert.equal(r.ok,false);assert.equal(status(r,id),"BLOCKED");}
});
test("only fixed staging management endpoint, GET, no redirects or cookies",async()=>{
  let calls=0;
  const report=await checkHostedAuth("fixture-management-token",async(url,opts)=>{
    calls++;assert.equal(url,managementUrl);assert.equal(opts.method,"GET");
    assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");
    assert.equal(opts.headers.Authorization,"Bearer fixture-management-token");
    return Response.json(good);
  });
  assert.equal(calls,1);assert.equal(report.ok,true);
});
test("missing, public, secret or whitespace-containing tokens never trigger a request",async()=>{
  for(const token of [undefined,"","sb_publishable_fixture","sb_secret_fixture","a b"]){
    await assert.rejects(checkHostedAuth(token,()=>{assert.fail("unexpected network");}),/MANAGEMENT_ACCESS_TOKEN_REQUIRED/);
  }
});
test("error responses, malformed and oversized responses are sanitized and fail closed",async()=>{
  for(const [factory,code] of [
    [()=>new Response("sensitive fixture",{status:403}),/MANAGEMENT_ACCESS_DENIED/],
    [()=>new Response("sensitive fixture",{status:429}),/MANAGEMENT_RATE_LIMITED/],
    [()=>new Response("sensitive fixture",{status:302}),/MANAGEMENT_HTTP_ERROR/],
    [()=>new Response("sensitive fixture",{headers:{"content-type":"application/json"}}),/INVALID_CONFIG_RESPONSE/],
    [()=>Response.json(null),/INVALID_CONFIG_RESPONSE/],
    [()=>new Response("x",{headers:{"content-type":"application/json","content-length":"1048577"}}),/CONFIG_RESPONSE_TOO_LARGE/],
    [()=>new Response("x".repeat(1048577),{headers:{"content-type":"application/json"}}),/CONFIG_RESPONSE_TOO_LARGE/],
    [()=>{throw new Error("sensitive fixture");},/MANAGEMENT_NETWORK_OR_REDIRECT/]
  ]){
    await assert.rejects(checkHostedAuth("fixture-token",factory),error=>{assert.match(error.message,code);assert(!error.message.includes("sensitive"));return true;});
  }
});
