import test from "node:test";
import assert from "node:assert/strict";
import {w04StagingTarget} from "../../src/lib/w04-staging-target.mjs";
const projectRef="a".repeat(20),origin="https://staging.fixture.invalid",
  target={enabled:"true",projectRef,url:`https://${projectRef}.supabase.co`,origin,expectedOrigin:origin,key:"sb_publishable_fixture"};
test("W04 activation readiness: explicit Staging target and origin required, no production routing or private key",()=>{
 assert.deepEqual(w04StagingTarget(target),{url:target.url,key:target.key});
 for(const patch of [{enabled:"false"},{projectRef:undefined},{url:"https://other.supabase.co"},{origin:"https://other.fixture.invalid"},
 {origin:"http://localhost",expectedOrigin:"http://localhost"},{origin:"https://freegment.com",expectedOrigin:"https://freegment.com"},
 {origin:"https://ton-marketplace-cvj.pages.dev",expectedOrigin:"https://ton-marketplace-cvj.pages.dev"},{key:"sb_secret_fixture"},
 {key:"e30."+Buffer.from(JSON.stringify({role:"service_role"})).toString("base64url")+".sig"}])
  assert.equal(w04StagingTarget({...target,...patch}),null);
});
