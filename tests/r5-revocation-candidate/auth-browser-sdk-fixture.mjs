// Browser-only synthetic integration, bundled from the locked local npm graph.
import {createClient} from "@supabase/supabase-js";
import {strictBrowserAuthOptions} from "../../src/lib/browser-auth-lock.ts";
import {createAdsMfaController} from "../../src/lib/ads-mfa-controller.ts";
import {adminNativeScope} from "../../src/lib/admin-native-scope.ts";
import {requireAdminContinuity} from "../../src/lib/admin-operation-scope.ts";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../../src/lib/admin-auth-coordination.mjs";
import {requireReleasedLock} from "./browser-release-check.mjs";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const fakeOrigin="https://auth-fixture.invalid",storageKey="r5-browser-sdk-fixture";
const worker=location.pathname==="/sdk-worker";
const bus=new BroadcastChannel("r5-sdk-fixture-command-v1");
const send=(kind,id,extra={})=>bus.postMessage({from:worker?"worker":"controller",kind,id,...extra});
const check=(v,m)=>{if(!v)throw Error(m)};
const user={id:actor,aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2025-01-01T00:00:00Z",is_anonymous:false,factors:[]};
const enc=x=>btoa(JSON.stringify(x)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const response=(id,ttl=3600,phase="login")=>({access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:actor,session_id:id,jti:"fixture-"+phase,aal:"aal2",role:"authenticated",aud:"authenticated",iss:fakeOrigin+"/auth/v1",exp:Math.floor(Date.now()/1000)+ttl,iat:Math.floor(Date.now()/1000),amr:[{method:"password",timestamp:1700000000}]})+".c3ludGhldGlj",refresh_token:"synthetic-refresh-"+id+"-"+phase,token_type:"bearer",expires_in:3600,user});
let next=sid,refreshRelease,refreshPending=false,refreshId=4,refreshPhase="manual";
const unexpected=[],events=[],signInScopes=new Set(),refreshEvents=new Set(),storageRemovals=new Set();
let nullLogoutEvents=0,initialObserved=false,logoutCalls=0,exactLogoutCalls=0;
const requestTrace=[],refreshRequests=new Set();
let controllerPhase="startup";
const denyRequest=(reason)=>{unexpected.push(reason);return Response.json({code:"fixture_unexpected_request",msg:"Unexpected synthetic Auth request"},{status:400})};
const checkRequests=()=>check(unexpected.length===0,"Unexpected SDK HTTP request: "+unexpected.join("; "));
const exactLogout=()=>{checkRequests();check(logoutCalls===1&&exactLogoutCalls===1,"Expected one exact logout; calls="+logoutCalls+", exact="+exactLogoutCalls)};
const syntheticRefreshKey=phase=>"synthetic-refresh-"+other+"-"+phase;
const sdkLockName="lock:"+storageKey;
let stagedNearExpiry=null;
const stagedRefreshes=new Set();
// Stage the synthetic near-expiry session inside the actual shared SDK
// lock, before its callback reads storage. Publishing the fixture before
// acquisition leaves a window for another real SDK consumer to refresh it.
// Delegate every acquisition to the unchanged strict production adapter.
// No bypass, retry, lock stealing or extra allowed HTTP request.
const fixtureLock=(name,timeout,run)=>strictBrowserAuthOptions.lock(name,timeout,async()=>{
 if(worker&&stagedNearExpiry&&name===sdkLockName){
  const staged=stagedNearExpiry;stagedNearExpiry=null;
  check(refreshPending&&refreshPhase===staged.phase&&refreshId===staged.id&&!stagedRefreshes.has(staged.phase),"Unexpected near-expiry fixture staging");
  const held=await navigator.locks.query();
  check(held.held.filter(x=>x.name===sdkLockName&&x.mode==="exclusive").length===1,"Near-expiry fixture staged without exclusive SDK lock");
  const saved=JSON.parse(localStorage.getItem(storageKey));
  check(saved?.refresh_token===syntheticRefreshKey(staged.predecessor),"Wrong near-expiry predecessor");
  const near=response(other,30,staged.phase+"-near");
  saved.access_token=near.access_token;saved.expires_at=Math.floor(Date.now()/1000)+30;saved.expires_in=30;
  localStorage.setItem(storageKey,JSON.stringify(saved));stagedRefreshes.add(staged.phase);
  send(staged.notice,staged.id,{count:invalidations});
 }
 return run();
});
// Storage events and SDK events are independent browser channels. Record the
// exact synthetic removal, not any earlier SIGNED_OUT or any null storage event.
const observeStorage=e=>{
 if(e.storageArea!==localStorage||e.key!==storageKey||e.newValue!==null||!e.oldValue)return;
 try{const previous=JSON.parse(e.oldValue);if(typeof previous.refresh_token==="string")storageRemovals.add(previous.refresh_token)}catch{/* malformed fixture storage cannot satisfy barrier */}
};
window.addEventListener("storage",observeStorage);
const expectedKey=id=>JSON.stringify([actor,id]);
const mockFetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input.url),method=init?.method??(typeof input==="string"?"GET":input.method);
 const phase=worker?refreshPhase:controllerPhase;
 const grant=url.searchParams.get("grant_type");
 // Never record bearer, refresh token, password, query values or full URL.
 const route=url.origin===fakeOrigin&&["/auth/v1/token","/auth/v1/user","/auth/v1/logout"].includes(url.pathname)?url.pathname:"unapproved-route";
 requestTrace.push({phase,method:["GET","POST"].includes(method)?method:"other",route,grant:["password","refresh_token"].includes(grant)?grant:null});
 if(url.origin!==fakeOrigin)return denyRequest("foreign origin in "+phase);
 if(method==="POST"&&url.pathname==="/auth/v1/token"){
  if(grant==="password"){
   if(worker||!["login-initial","login-replacement"].includes(controllerPhase))return denyRequest("password outside login phase");
   return Response.json(response(next));
  }
  if(grant==="refresh_token"&&!worker)return denyRequest("controller refresh forbidden in "+phase);
  if(grant==="refresh_token"&&worker&&refreshPending){
   if(refreshRelease||refreshRequests.has(refreshPhase))return denyRequest("duplicate refresh in "+refreshPhase);
   let body;try{body=JSON.parse(init?.body??"null")}catch{return denyRequest("invalid refresh body")}
   const expected=refreshPhase==="manual"?"synthetic-refresh-"+other+"-login":refreshPhase==="automatic"?syntheticRefreshKey("manual"):syntheticRefreshKey("automatic");
   if(body?.refresh_token!==expected)return denyRequest("wrong refresh predecessor in "+refreshPhase);
   refreshRequests.add(refreshPhase);
   const phase=refreshPhase,id=refreshId;
   await new Promise(resolve=>{refreshRelease=resolve;send("refresh-started",id)});
   return Response.json(response(other,3600,phase));
  }
 }
 if(method==="GET"&&url.pathname==="/auth/v1/user")return Response.json(user);
 if(method==="POST"&&url.pathname==="/auth/v1/logout"){
  logoutCalls++;
  const headers=new Headers(init?.headers??(typeof input==="string"?undefined:input.headers));
  const bearer=headers.get("authorization")??"";
  let payload;try{payload=JSON.parse(atob(bearer.slice(7).split(".")[1].replaceAll("-","+").replaceAll("_","/")))}catch{return denyRequest("invalid logout bearer")}
  if(worker||controllerPhase!=="logout-race"||logoutCalls!==1||url.searchParams.get("scope")!=="local"||!bearer.startsWith("Bearer ")||payload?.sub!==actor||payload?.session_id!==other||payload?.jti!=="fixture-logout-race")return denyRequest("logout did not use exact rotated synthetic session and local scope");
  exactLogoutCalls++;
  return new Response(null,{status:204});
 }
 return denyRequest("unapproved request "+method+" "+route+" in "+phase);
};
const client=createClient(fakeOrigin,"synthetic-browser-public-key",{auth:{autoRefreshToken:false,detectSessionInUrl:false,persistSession:true,storageKey,...strictBrowserAuthOptions,lock:fixtureLock},global:{fetch:mockFetch}});
const read=async()=>{const r=await client.auth.getSession();check(!r.error,"SDK session read failed");return r.data.session};
const gate=createAdsMfaController({exclusive:exclusiveAdminAuth,now:Date.now,session:read,assurance:async()=>{const r=await client.auth.mfa.getAuthenticatorAssuranceLevel();check(!r.error,"SDK AAL read failed");return r.data.currentLevel},factors:async()=>[],enroll:async()=>{throw Error("MFA enrollment forbidden")},verify:async()=>{throw Error("MFA write forbidden")}});
gate.start();
const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
 events.push(event);
 if(event==="INITIAL_SESSION")initialObserved=true;
 const scope=adminNativeScope(session,Date.now());
 if(event==="SIGNED_IN"&&scope)signInScopes.add(scope.key);
 if(event==="TOKEN_REFRESHED"&&scope?.key===expectedKey(other)&&session?.refresh_token)refreshEvents.add(session.refresh_token);
 if(event==="SIGNED_OUT"&&session===null)nullLogoutEvents++;
 gate.authEvent(event,session);
});
let invalidations=0;
const unsubscribe=subscribeAdminInvalidation(()=>{invalidations++;gate.invalidate();if(worker)send("invalidated",0,{count:invalidations,ready:gate.getSnapshot().ready})});
function cleanup(){window.removeEventListener("storage",observeStorage);subscription.unsubscribe();unsubscribe();gate.stop();bus.close()}
async function until(fn,reason){const deadline=performance.now()+5000;while(!await fn()){if(performance.now()>=deadline)throw Error(reason);await new Promise(r=>setTimeout(r,30))}}
if(worker){
 let before=null,logoutBaseline=0,readyOnce;
 const prepareWorker=()=>readyOnce??=(async()=>{await until(()=>initialObserved,"Worker SDK initial session event missing");check(await read()===null,"Worker startup session not empty");checkRequests();return window.top===window})();
 bus.onmessage=async e=>{
  const m=e.data;if(m?.from!=="controller")return;
  try{
   if(m.kind==="ping"){send("ready",m.id,{top:await prepareWorker()});return}
   if(m.kind==="prime"){
    await until(()=>signInScopes.has(expectedKey(sid))&&invalidations>=2,"No exact initial SDK sign-in and complete invalidation pair");
    before=adminNativeScope(await read(),Date.now());check(before?.key===expectedKey(sid),"Initial scope missing or wrong");
    await gate.inspect(true);check(gate.getSnapshot().ready,"Initial MFA gate not ready");
    send("primed",m.id);return
   }
   if(m.kind==="replacement"){
    // Count alone is insufficient: delayed duplicate initial SIGNED_IN events
    // must not satisfy the replacement barrier. Observe the exact synthetic key.
    await until(()=>signInScopes.has(expectedKey(other))&&invalidations>=4,"No exact replacement SDK sign-in and complete invalidation pair");
    await gate.inspect();check(!gate.getSnapshot().ready,"Remote authorization reopened");
    const actual=adminNativeScope(await read(),Date.now());check(actual?.key===expectedKey(other)&&before?.key===expectedKey(sid)&&actual.key!==before.key,"Replacement scope missing or wrong");
    let rejected=false;try{await requireAdminContinuity(before,read,()=>true,Date.now)}catch{rejected=true}
    check(rejected,"Old scope accepted");await gate.inspect(true);check(gate.getSnapshot().ready,"Fresh scope not ready");send("replaced",m.id);return
   }
   if(m.kind==="refresh"){
    const baseline=events.filter(x=>x==="TOKEN_REFRESHED").length;
    refreshPending=true;refreshPhase="manual";refreshRelease=undefined;
    const r=await client.auth.refreshSession();refreshPending=false;refreshRelease=undefined;check(!r.error,"SDK refresh failed");
    check(events.filter(x=>x==="TOKEN_REFRESHED").length>baseline&&refreshEvents.has(syntheticRefreshKey("manual"))&&r.data.session?.refresh_token===syntheticRefreshKey("manual"),"Missing exact new SDK refresh event");
    await until(()=>invalidations>=6,"Missing complete manual refresh invalidation pair");
    checkRequests();check(refreshRequests.has("manual"),"Missing exact manual refresh request");
    await gate.inspect();check(!gate.getSnapshot().ready,"Late refresh reopened gate");send("refreshed",m.id);return
   }
   if(m.kind==="auto-refresh"){
    await until(()=>invalidations>=6,"Prior manual refresh invalidation incomplete");
    await gate.inspect(true);check(gate.getSnapshot().ready,"Fresh gate not ready before automatic refresh");
    const baseline=events.filter(x=>x==="TOKEN_REFRESHED").length;
    refreshId=7;refreshPhase="automatic";refreshPending=true;refreshRelease=undefined;
    stagedNearExpiry={phase:"automatic",id:7,predecessor:"manual",notice:"auto-prepared"};
    try{
     await client.auth.startAutoRefresh();
     await until(()=>events.filter(x=>x==="TOKEN_REFRESHED").length>baseline&&refreshEvents.has(syntheticRefreshKey("automatic")),"No exact automatic SDK refresh event");
     await client.auth.stopAutoRefresh();
     await until(()=>invalidations>=8,"Missing complete automatic refresh invalidation pair");
     await gate.inspect();check(!gate.getSnapshot().ready,"Automatic refresh reopened sealed authorization");
     // The SDK operation must have committed and released its storage lock.
     check((await read())?.refresh_token===syntheticRefreshKey("automatic"),"Automatic refresh commit not observed");
    }finally{refreshPending=false;refreshRelease?.();refreshRelease=undefined;await client.auth.stopAutoRefresh()}
    checkRequests();check(stagedNearExpiry===null&&stagedRefreshes.has("automatic")&&refreshRequests.has("automatic"),"Missing exact automatic refresh request and locked staging");send("auto-refreshed",7);return
   }
   if(m.kind==="logout-race"){
    check(refreshEvents.has(syntheticRefreshKey("automatic"))&&invalidations>=8,"Prior automatic refresh incomplete");
    logoutBaseline=nullLogoutEvents;
    refreshId=8;refreshPhase="logout-race";refreshPending=true;refreshRelease=undefined;
    stagedNearExpiry={phase:"logout-race",id:8,predecessor:"automatic",notice:"race-prepared"};
    try{
     await client.auth.startAutoRefresh();
     await until(()=>refreshEvents.has(syntheticRefreshKey("logout-race")),"Missing exact concurrent refresh event");
    }finally{refreshPending=false;refreshRelease?.();refreshRelease=undefined;await client.auth.stopAutoRefresh()}
    checkRequests();check(stagedNearExpiry===null&&stagedRefreshes.has("logout-race")&&refreshRequests.has("logout-race"),"Missing exact concurrent refresh request and locked staging");
    check(!gate.getSnapshot().ready,"Logout race reopened authorization");send("race-drained",8);return
   }
   if(m.kind==="release"){check(refreshPending&&refreshRelease,"No pending refresh");refreshRelease();return}
   if(m.kind==="logout"){
    await until(()=>nullLogoutEvents>logoutBaseline&&invalidations>=10&&storageRemovals.has(syntheticRefreshKey("logout-race")),"No fresh SDK logout, exact storage removal and complete invalidation pair");
    check(await read()===null,"Logout left old SDK session");
    check(!gate.getSnapshot().ready,"Logout left old admin authorization");
    check(localStorage.getItem(storageKey)===null&&localStorage.getItem(storageKey+"-user")===null,"Session storage not cleared");
    await gate.inspect(true);check(!gate.getSnapshot().ready,"Logged-out gate explicitly reopened");
    checkRequests();check(logoutCalls===0&&refreshRequests.size===3&&stagedRefreshes.size===2&&stagedNearExpiry===null,"Worker HTTP lifecycle mismatch");send("logged-out",m.id,{requestTrace});cleanup();
   }
  }catch(error){send("failure",m.id,{error:String(error),requestTrace,unexpected:[...unexpected]})}
 };
}else{
 const inbox=[],waiters=new Set(),results=[];
 bus.onmessage=e=>{if(e.data?.from==="worker"){inbox.push(e.data);for(const fn of waiters)fn()}};
 function wait(kind,id){
  return new Promise((resolve,reject)=>{
   const find=()=>{const i=inbox.findIndex(m=>(m.kind===kind&&m.id===id)||m.kind==="failure");if(i<0)return;clearTimeout(timer);waiters.delete(find);const m=inbox.splice(i,1)[0];if(m.kind==="failure")reject(Error(m.error+"; worker trace="+JSON.stringify(m.requestTrace??[])));else resolve(m)};
   const timer=setTimeout(()=>{waiters.delete(find);reject(Error("SDK fixture timeout "+kind+" "+id))},8000);
   waiters.add(find);find();
  });
 }
 const report=async v=>{const r=await fetch("/result",{method:"POST",body:JSON.stringify(v)});check(r.ok,"Result rejected")};
 const login=()=>exclusiveAdminAuth(()=>true,async()=>{const r=await client.auth.signInWithPassword({email:"fixture@example.invalid",password:"synthetic-only"});check(!r.error&&adminNativeScope(r.data.session,Date.now())?.key===expectedKey(next),"SDK synthetic login failed or wrong scope")});
 try{
  await until(()=>initialObserved,"Controller SDK initial session event missing");
  check(await read()===null,"Controller startup session not empty");
  checkRequests();
  const ping=setInterval(()=>send("ping",1),100);let ready;
  try{send("ping",1);ready=await wait("ready",1)}finally{clearInterval(ping)}
  check(window.top===window&&ready.top,"Expected two top-level pages");results.push("real browser SDK in two top-level pages");
  controllerPhase="login-initial";await login();await requireReleasedLock();send("prime",2);await wait("primed",2);checkRequests();results.push("remote SDK sign-in and verified local scope");
  controllerPhase="login-replacement";next=other;await login();await requireReleasedLock();send("replacement",3);await wait("replaced",3);checkRequests();results.push("SDK session replacement rejects old authority");
  // Drain earlier invalidations; wait for this operation's new notification.
  for(let i=inbox.length-1;i>=0;i--)if(inbox[i].kind==="invalidated")inbox.splice(i,1);
  controllerPhase="manual-refresh";send("refresh",4);await wait("refresh-started",4);
  await exclusiveAdminAuth(()=>true,async()=>{const notice=await wait("invalidated",0);check(notice.count===5&&notice.ready===false,"Remote gate not sealed by current manual refresh")});
  await requireReleasedLock();send("release",4);await wait("refreshed",4);checkRequests();results.push("delayed actual SDK refresh remains sealed");
  controllerPhase="automatic-refresh";send("auto-refresh",7);const prepared=await wait("auto-prepared",7);await wait("refresh-started",7);
  // The worker reports the current invalidation counter; accept only a new signal.
  for(let i=inbox.length-1;i>=0;i--)if(inbox[i].kind==="invalidated"&&inbox[i].count<=prepared.count)inbox.splice(i,1);
  await exclusiveAdminAuth(()=>true,async()=>{const notice=await wait("invalidated",0);check(notice.count===prepared.count+1&&notice.ready===false,"Automatic refresh did not receive fresh invalidation")});
  await requireReleasedLock();send("release",7);await wait("auto-refreshed",7);checkRequests();results.push("actual browser SDK automatic refresh remains sealed");
  // Deliberately overlap a second real automatic refresh with signout. The
  // same strict SDK storage lock used by the formal app must queue the logout;
  // the separate app lock must seal remote authorization before refresh release.
  controllerPhase="logout-race";send("logout-race",8);const race=await wait("race-prepared",8);await wait("refresh-started",8);
  const held=await navigator.locks.query();check(held.held.filter(x=>x.name===sdkLockName).length===1,"Refresh lacks exclusive SDK storage lock");
  for(let i=inbox.length-1;i>=0;i--)if(inbox[i].kind==="invalidated"&&inbox[i].count<=race.count)inbox.splice(i,1);
  const logout=exclusiveAdminAuth(()=>true,async()=>{const r=await client.auth.signOut({scope:"local"});check(!r.error,"SDK signout failed")});
  // Attach rejection observer immediately; no retry or alternate logout path.
  logout.catch(()=>{});
  const notice=await wait("invalidated",0);check(notice.count===race.count+1&&notice.ready===false,"Logout did not seal remote authorization");
  await until(async()=>{const q=await navigator.locks.query();return q.held.filter(x=>x.name===sdkLockName).length===1&&q.pending.filter(x=>x.name===sdkLockName).length===1},"Logout not queued behind pending refresh");
  send("release",8);await wait("race-drained",8);await logout;exactLogout();
  await requireReleasedLock();send("logout",5);await wait("logged-out",5);check(await read()===null&&localStorage.getItem(storageKey)===null&&localStorage.getItem(storageKey+"-user")===null,"Controller session not cleared");
  check(!(await navigator.locks.query()).held.some(x=>x.name===sdkLockName)&&!(await navigator.locks.query()).pending.some(x=>x.name===sdkLockName),"SDK storage lock leaked after logout");
  exactLogout();results.push("SDK cross-page logout and storage cleanup");
  await report({ok:true,results});
 }catch(error){await report({ok:false,error:String(error),results,requestTrace,unexpected:[...unexpected],logoutCalls,exactLogoutCalls})}finally{cleanup()}
}
