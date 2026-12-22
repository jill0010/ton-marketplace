// Existing locked dependencies; CI invokes this inside its existing offline
// frontend runner. No real target/key or server; use a fresh temp output.
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readdirSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {w04StagingTarget} from "../src/lib/w04-staging-target.mjs";
const root=resolve(import.meta.dirname,".."),cli=resolve(root,"node_modules/vite/bin/vite.js");
const ref="a".repeat(20),url=`https://${ref}.supabase.co`,origin="https://admin.fixture.invalid",key="sb_publishable_synthetic_offline";
const fixture={VITE_W04_OFFICIAL_UPLOAD_ENABLED:"true",VITE_W04_TARGET_PROJECT_REF:ref,VITE_SUPABASE_URL:url,VITE_W04_ADMIN_ORIGIN:origin,VITE_SUPABASE_PUBLISHABLE_KEY:key};
function build(env,ok,inspect=()=>{}){
 const out=mkdtempSync(join(tmpdir(),"w04-staging-build-"));
 try{
  const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("VITE_")));
  const run=spawnSync(process.execPath,[cli,"build","--config","vite.w04-staging.config.mjs","--outDir",out],{cwd:root,env:{...clean,...env},encoding:"utf8",timeout:120000});
  if(ok){assert.equal(run.status,0,run.error?.message??run.stderr);inspect(out);}
  else{assert.notEqual(run.status,0);assert.match(run.stderr,/W04_STAGING_BUILD_HOLD/);}
 }finally{rmSync(out,{recursive:true,force:true});}
}
function inspect(out,enabled){
 assert.deepEqual(readdirSync(out).sort(),["_headers","_redirects","assets","index.html"]);
 const files=readdirSync(join(out,"assets")).sort();
 assert.equal(files.length,enabled?3:2);
 assert.ok(files.every(f=>/^(?:index|W04OfficialUploadEntry)-[\w-]+\.(?:js|css)$/.test(f)));
 const js=files.filter(f=>f.endsWith(".js")).map(f=>readFileSync(join(out,"assets",f),"utf8")).join("\n");
 const css=readFileSync(join(out,"assets",files.find(f=>f.endsWith(".css"))),"utf8");
 const html=readFileSync(join(out,"index.html"),"utf8"),headers=readFileSync(join(out,"_headers"),"utf8");
 assert.match(css,/\.bg-indigo-600\b/); // explicit component scan, not unstyled auth
 assert.match(css,/\.space-y-4\b/);
 assert.match(html,/http-equiv="Content-Security-Policy"/);
 assert.ok(headers.includes(`connect-src ${enabled?url:"'none'"};`));
 assert.ok(headers.includes("frame-ancestors 'none'"));assert.match(headers,/Cache-Control: no-store/);
 assert.equal(readFileSync(join(out,"_redirects"),"utf8"),"/admin/products /index.html 200\n");
 assert.doesNotMatch(js,/v4-customer-mini-app|freegment-tonconnect-manifest|telegram-login|tonconnect-manifest\.json|freegment-admin-email-candidate|admin-product-management|signInAnonymously\(\)/);
 if(enabled){
  assert.ok(js.includes("w04-official-product-admin"));assert.ok(js.includes(url));assert.ok(js.includes(origin));
  assert.ok(js.includes(key));assert.ok(files.some(f=>f.startsWith("W04OfficialUploadEntry-")));
 }else{
  assert.ok(js.includes("W04 HOLD"));assert.ok(!js.includes("w04-official-product-admin"));assert.ok(!js.includes(key));assert.ok(!js.includes(url));
  assert.ok(!js.includes("prod-env-must-not-appear"));assert.ok(!js.includes("qmvvlkierfiogituccbo"));
  assert.ok(!files.some(f=>f.startsWith("W04OfficialUploadEntry-")));
 }
}
test("OFF actual build is HOLD-only even with inherited target/key; no production site assets or auth chunk",()=>{
 build({...fixture,VITE_W04_OFFICIAL_UPLOAD_ENABLED:"false",VITE_SUPABASE_PUBLISHABLE_KEY:"prod-env-must-not-appear",VITE_W04_TARGET_PROJECT_REF:"qmvvlkierfiogituccbo",VITE_SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co"},true,d=>inspect(d,false));
});
test("ON synthetic build has only reviewed W04 chunk and exact target CSP",()=>build(fixture,true,d=>inspect(d,true)));
test("build rejects missing target, production project/origin, proof origin and secret key",()=>{
 for(const change of [
  {VITE_W04_TARGET_PROJECT_REF:""},{VITE_W04_TARGET_PROJECT_REF:"qmvvlkierfiogituccbo",VITE_SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co"},
  {VITE_W04_ADMIN_ORIGIN:"https://freegment.com"},{VITE_W04_ADMIN_ORIGIN:"https://preview.ton-marketplace-cvj.pages.dev"},
  {VITE_W04_ADMIN_ORIGIN:"https://w04-staging-proof-capture.pages.dev"},{VITE_SUPABASE_PUBLISHABLE_KEY:"sb_secret_synthetic"},
  {VITE_W04_OFFICIAL_UPLOAD_ENABLED:"yes"},{VITE_SUPABASE_URL:"https://different.invalid"},
 ])build({...fixture,...change},false);
});
test("runtime guard rejects origin disagreement and aliases; no legacy fallback",()=>{
 const config={enabled:"true",projectRef:ref,url,origin,expectedOrigin:origin,key};
 assert.deepEqual(w04StagingTarget(config),{url,key});
 for(const wrong of ["https://other.fixture.invalid","https://freegment.com","https://staging.freegment.com","https://ton-marketplace-cvj.pages.dev","https://w04-staging-proof-capture.pages.dev","http://admin.fixture.invalid"]){
  assert.equal(w04StagingTarget({...config,origin:wrong}),null);
  assert.deepEqual(w04StagingTarget({...config,origin:wrong,expectedOrigin:wrong}),wrong==="https://other.fixture.invalid"?{url,key}:null); // bound alternate origin is acceptable only when explicitly configured
 }
 assert.equal(w04StagingTarget({...config,enabled:"false"}),null);
});
