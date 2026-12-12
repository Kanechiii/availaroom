import test from "node:test";
import assert from "node:assert/strict";
import {fixtureServerConfig} from "./ui-fixture-server.mjs";
test("fixture preview stays loopback-only and outside the normal Vite config",()=>{
  for(const port of [4181,4182]){
    const c=fixtureServerConfig(port);
    assert.equal(c.configFile,false);
    assert.equal(c.envDir,false);
    assert.deepEqual(c.envPrefix,[]);
    assert.equal(c.server.host,"127.0.0.1");
    assert.equal(c.server.port,port);
    assert.equal(c.server.strictPort,true);
    assert.equal(c.server.cors,false);
    assert.equal(c.server.headers["Content-Security-Policy"],"connect-src 'self' ws://127.0.0.1:"+port);
    assert.match(c.resolve.alias[0].replacement,/tests[\\/]browser[\\/]auth-fixture\.tsx$/);
  }
  for(const port of [8443,0,80,"4182",null])assert.throws(()=>fixtureServerConfig(port),/Unexpected UI fixture port/);
});
