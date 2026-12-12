// Local-only UI fixture server, shared with the responsive browser audit.
// Never referenced by production application source or its Vite build config.
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve} from "node:path";

const root=fileURLToPath(new URL("../",import.meta.url));
const host="127.0.0.1";
const auditPort=4181,manualPort=4182;

export function fixtureServerConfig(port=auditPort){
  if(port!==auditPort&&port!==manualPort)throw new Error("Unexpected UI fixture port");
  return {
    root,
    configFile:false,
    envDir:false,
    // Do not load .env files or expose inherited VITE_* settings.
    envPrefix:[],
    plugins:[react(),tailwindcss(),{
      name:"reload-dashboard-fixtures",
      // The provider and its consumers must share one React context after an edit.
      handleHotUpdate({file,server}){
        if(![resolve(root,"tests/browser/operations-fixture.ts"),resolve(root,"tests/browser/auth-fixture.tsx")].includes(resolve(file)))return;
        server.ws.send({type:"full-reload"});
        return [];
      },
    }],
    resolve:{alias:[
      {find:"./auth/AuthProvider",replacement:resolve(root,"tests/browser/auth-fixture.tsx")},
      {find:"@",replacement:resolve(root,"src")},
    ]},
    server:{
      host,port,strictPort:true,cors:false,
      // Prevent hosted fetches/WebSockets from this fictional preview;
      // allow only the local preview origin and its Vite HMR socket.
      headers:{
        "Content-Security-Policy":"connect-src 'self' ws://"+host+":"+port,
        "Referrer-Policy":"no-referrer",
        "X-Robots-Tag":"noindex, nofollow",
      },
    },
  };
}

export function createFixtureServer(port=auditPort){
  return createServer(fixtureServerConfig(port));
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  // No host/port overrides or remote-preview arguments.
  if(process.argv.length!==2)throw new Error("Run pnpm run dev:ui without extra arguments");
  const server=await createFixtureServer(manualPort);
  try{
    await server.listen();
    const origin="http://"+host+":"+manualPort;
    console.log("\nAvailaRoom local UI preview — fictional data only (not real authentication)");
    for(const role of ["student","instructor","security","admin"]){
      console.log(role.padEnd(12)+origin+"/?fixtureLive=1&fixtureRole="+role+"&fixtureOpsCase=ui-refinement");
    }
    console.log("Use the normal pnpm run dev command for genuine authentication. Ctrl+C to stop.\n");
  }catch(error){await server.close();throw error;}
  let stopping=false;
  const stop=async()=>{if(stopping)return;stopping=true;await server.close();};
  process.once("SIGINT",()=>{void stop();});
  process.once("SIGTERM",()=>{void stop();});
}
