// Real locked Supabase SDK, synthetic responses and in-memory storage only.
// No real JWT signatures, account, OTP, wallet, network, or actual backend.
import test from "node:test";
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {createStrictAuthLock,sdkAuthLockOptions,SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS} from "../../src/lib/strict-auth-lock.ts";
import {createAdsMfaController} from "../../src/lib/ads-mfa-controller.ts";
import {adminNativeScope} from "../../src/lib/admin-native-scope.ts";
import {requireAdminContinuity} from "../../src/lib/admin-operation-scope.ts";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const origin="https://auth-fixture.invalid";
const user={id:actor,aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2025-01-01T00:00:00Z",is_anonymous:false,factors:[]};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=(sessionId,aal="aal2",ttl=3600)=>enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:actor,session_id:sessionId,aal,role:"authenticated",aud:"authenticated",iss:origin+"/auth/v1",exp:Math.floor(Date.now()/1000)+ttl,iat:Math.floor(Date.now()/1000),amr:[{method:"password",timestamp:1700000000}]})+".c3ludGhldGlj";
const response=(sessionId,aal="aal2")=>({access_token:token(sessionId,aal),refresh_token:"synthetic-refresh-"+sessionId,token_type:"bearer",expires_in:3600,user});
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function fixture(authOptions={}){
 let next=sid,refresh=null;
 const storage=new Map(),calls=[],events=[],unexpected=[];
 const mockFetch=async(input,init)=>{
  const url=new URL(typeof input==="string"?input:input.url);
  const method=init?.method??(typeof input==="string"?"GET":input.method);
  calls.push([method,url.pathname,url.search]);
  if(url.origin!==origin){unexpected.push("foreign origin");throw Error("Unexpected mock origin")}
  if(method==="POST"&&url.pathname==="/auth/v1/token"){
   if(url.searchParams.get("grant_type")==="password")return Response.json(response(next));
   if(url.searchParams.get("grant_type")==="refresh_token"){if(refresh){refresh.started.resolve();await refresh.release.promise}return Response.json(response(next))}
  }
  if(method==="GET"&&url.pathname==="/auth/v1/user")return Response.json(user);
  if(method==="POST"&&url.pathname==="/auth/v1/logout")return new Response(null,{status:204});
  unexpected.push(method+" "+url.pathname);throw Error("Unexpected mock route");
 };
 const client=createClient(origin,"synthetic-public-fixture-key",{auth:{autoRefreshToken:false,detectSessionInUrl:false,persistSession:true,storageKey:"r5-auth-fixture",...authOptions,storage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{storage.set(k,v)},removeItem:k=>{storage.delete(k)}}},global:{fetch:mockFetch}});
 const read=async()=>{const r=await client.auth.getSession();assert.equal(r.error,null);return r.data.session};
 const gate=createAdsMfaController({exclusive:async(live,run)=>{assert.ok(live());return run()},now:Date.now,session:read,assurance:async()=>{const r=await client.auth.mfa.getAuthenticatorAssuranceLevel();assert.equal(r.error,null);return r.data.currentLevel},factors:async()=>[],enroll:async()=>{throw Error("Enrollment forbidden in fixture")},verify:async()=>{throw Error("MFA writes forbidden in fixture")}});
 gate.start();
 const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{events.push(event);gate.authEvent(event,session)});
 return {client,gate,read,calls,events,storage,unexpected,nearExpiry:()=>{const saved=JSON.parse(storage.get("r5-auth-fixture"));saved.access_token=token(next,"aal2",30);saved.expires_at=Math.floor(Date.now()/1000)+30;saved.expires_in=30;storage.set("r5-auth-fixture",JSON.stringify(saved))},change:id=>{next=id},pauseRefresh:()=>{refresh={started:deferred(),release:deferred()};return refresh},login:async()=>{const r=await client.auth.signInWithPassword({email:"fixture@example.invalid",password:"synthetic-only"});assert.equal(r.error,null);assert.ok(r.data.session);return r.data.session},close:()=>{subscription.unsubscribe();gate.stop();assert.deepEqual(unexpected,[])}};
}
test("locked Auth SDK login replacement and local signout invalidate old admission",async()=>{
 const f=fixture();
 try{
  const initial=await f.login(),before=adminNativeScope(initial,Date.now());assert.ok(before);
  await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  f.change(other);const replacement=await f.login();assert.notEqual(adminNativeScope(replacement,Date.now()).key,before.key);
  assert.equal(f.gate.getSnapshot().ready,false);
  await assert.rejects(requireAdminContinuity(before,f.read,()=>true,Date.now),/session changed/i);
  await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  const r=await f.client.auth.signOut({scope:"local"});assert.equal(r.error,null);assert.equal(await f.read(),null);assert.equal(f.gate.getSnapshot().ready,false);
  assert.ok(f.events.includes("SIGNED_IN"));assert.ok(f.events.includes("SIGNED_OUT"));
  assert.ok(!f.storage.has("r5-auth-fixture"));
 }finally{f.close()}
});
test("real SDK delayed refresh cannot reopen a remotely sealed MFA view",async()=>{
 const f=fixture();
 try{
  await f.login();await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  const wait=f.pauseRefresh(),pending=f.client.auth.refreshSession();
  await wait.started.promise;f.gate.invalidate();wait.release.resolve();
  const refreshed=await pending;assert.equal(refreshed.error,null);assert.ok(f.events.includes("TOKEN_REFRESHED"));
  await f.gate.inspect();assert.equal(f.gate.getSnapshot().ready,false);
  await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  assert.ok(f.calls.some(([,p,q])=>p==="/auth/v1/token"&&q.includes("refresh_token")));
 }finally{f.close()}
});

test("real SDK automatic refresh scheduler cannot reopen sealed authorization", {timeout:20000}, async()=>{
 const f=fixture();let hold,sub;
 try{
  await f.login();await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  const done=deferred();
  sub=f.client.auth.onAuthStateChange(event=>{if(event==="TOKEN_REFRESHED")done.resolve()}).data.subscription;
  hold=f.pauseRefresh();f.nearExpiry();
  await f.client.auth.startAutoRefresh();
  await hold.started.promise;
  f.gate.invalidate();hold.release.resolve();
  await done.promise;
  await f.client.auth.stopAutoRefresh();
  await f.gate.inspect();assert.equal(f.gate.getSnapshot().ready,false);
  assert.ok(f.calls.some(([,p,q])=>p==="/auth/v1/token"&&q.includes("refresh_token")));
  await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
 }finally{hold?.release.resolve();await f.client.auth.stopAutoRefresh();sub?.unsubscribe();f.close()}
});

test("locked real SDK forwards explicit strict Auth lock configuration during initialization read and logout",async()=>{
 const attempts=[],storageNames=new Set();
 let held=false;
 const strict=createStrictAuthLock(async(name,options,run)=>{
  assert.equal(options.mode,"exclusive");assert.equal("steal" in options,false);
  assert.equal(held,false,"unexpected overlapping native lock acquisition");
  storageNames.add(name);held=true;
  try{return await run({name})}finally{held=false}
 },()=>Error("Synthetic lock unavailable"));
 const options=sdkAuthLockOptions(async(name,timeout,run)=>{
  attempts.push(timeout);return strict(name,timeout,run);
 });
 const f=fixture(options);
 try{
  // No mocked SDK API. The actual client has to initialize and invoke its
  // configured lock; the only mock is the underlying lock/HTTP/storage port.
  const init=await f.client.auth.initialize();assert.equal(init.error,null);
  assert.equal(await f.read(),null);
  const initialized=attempts.length;assert.ok(initialized>0);
  await f.login();assert.ok(await f.read());
  await f.gate.inspect(true);assert.equal(f.gate.getSnapshot().ready,true);
  const r=await f.client.auth.signOut({scope:"local"});assert.equal(r.error,null);
  assert.equal(await f.read(),null);assert.equal(f.gate.getSnapshot().ready,false);
  assert.equal(f.storage.has("r5-auth-fixture"),false);assert.equal(held,false);
  assert.ok(attempts.length>initialized);
  assert.ok(attempts.every(n=>n===SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS));
  assert.deepEqual([...storageNames],["lock:r5-auth-fixture"]);
 }finally{f.close()}
});
