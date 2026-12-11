// Offline Build Output API configuration. No credentials or deployment actions.
import {baselineHeaders} from "./frontend-security-headers.mjs";

export const outputConfigFile="vercel-output-config.json";

// Match the existing root and exact OAuth/recovery callback routes. A
// filesystem phase retains real JS, CSS, image and robots resources; unknown
// paths, including missing assets, remain 404s rather than HTML fallbacks.
// Vercel matches src against the pathname, excluding the query string.
export function buildOutputConfig(){
  return {
    version:3,
    routes:[
      {src:"^/.*$",headers:{...baselineHeaders},continue:true},
      {src:"^/auth/callback$",headers:{"Cache-Control":"no-store"},continue:true},
      {handle:"filesystem"},
      {src:"^/(?:auth/callback)?$",dest:"/index.html"},
    ],
  };
}
export function outputConfigText(){
  return JSON.stringify(buildOutputConfig(),null,2)+"\n";
}
