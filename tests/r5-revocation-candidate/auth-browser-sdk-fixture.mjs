// Browser-only synthetic integration, bundled from the locked local npm graph.
import {createClient} from "@supabase/supabase-js";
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
const response=(id,ttl=3600)=>({access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:actor,session_id:id,aal:"aal2",role:"authenticated",aud:"authenticated",iss:fakeOrigin+"/auth/v1",exp:Math.floor(Date.now()/1000)+ttl,iat:Math.floor(Date.now()/1000),amr:[{method:"password",timestamp:1700000000}]})+".c3ludGhldGlj",refresh_token:"synthetic-refresh-"+id,token_type:"bearer",expires_in:3600,user});
let next=sid,refreshRelease,refreshPending=false,refreshId=4;
const unexpected=[],events=[],signInScopes=new Set();
const expectedKey=id=>JSON.stringify([actor,id]);
const mockFetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input.url),method=init?.method??(typeof input==="string"?"GET":input.method);
 if(url.origin!==fakeOrigin){unexpected.push("origin");throw Error("Unexpected fixture origin")}
 if(method==="POST"&&url.pathname==="/auth/v1/token"){
  if(url.searchParams.get("grant_type")==="password")return Response.json(response(next));
  if(url.searchParams.get("grant_type")==="refresh_token"&&worker&&refreshPending){
   await new Promise(resolve=>{refreshRelease=resolve;send("refresh-started",refreshId)});
   return Response.json(response(other));
  }
 }
 if(method==="GET"&&url.pathname==="/auth/v1/user")return Response.json(user);
 if(method==="POST"&&url.pathname==="/auth/v1/logout")return new Response(null,{status:204});
 unexpected.push(method+" "+url.pathname);throw Error("Unexpected fixture route");
};
const client=createClient(fakeOrigin,"synthetic-browser-public-key",{auth:{autoRefreshToken:false,detectSessionInUrl:false,persistSession:true,storageKey},global:{fetch:mockFetch}});
const read=async()=>{const r=await client.auth.getSession();check(!r.error,"SDK session read failed");return r.data.session};
const gate=createAdsMfaController({exclusive:exclusiveAdminAuth,now:Date.now,session:read,assurance:async()=>{const r=await client.auth.mfa.getAuthenticatorAssuranceLevel();check(!r.error,"SDK AAL read failed");return r.data.currentLevel},factors:async()=>[],enroll:async()=>{throw Error("MFA enrollment forbidden")},verify:async()=>{throw Error("MFA write forbidden")}});
gate.start();
const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
 events.push(event);
 const scope=adminNativeScope(session,Date.now());
 if(event==="SIGNED_IN"&&scope)signInScopes.add(scope.key);
 gate.authEvent(event,session);
});
let invalidations=0;
const unsubscribe=subscribeAdminInvalidation(()=>{invalidations++;gate.invalidate();if(worker)send("invalidated",0,{count:invalidations,ready:gate.getSnapshot().ready})});
function cleanup(){subscription.unsubscribe();unsubscribe();gate.stop();bus.close()}
async function until(fn,reason){const deadline=performance.now()+5000;while(!await fn()){if(performance.now()>=deadline)throw Error(reason);await new Promise(r=>setTimeout(r,30))}}
if(worker){
 let before=null;
 bus.onmessage=async e=>{
  const m=e.data;if(m?.from!=="controller")return;
  try{
   if(m.kind==="ping"){await read();send("ready",m.id,{top:window.top===window});return}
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
    refreshPending=true;
    const r=await client.auth.refreshSession();refreshPending=false;check(!r.error,"SDK refresh failed");
    check(events.filter(x=>x==="TOKEN_REFRESHED").length>baseline,"Missing new SDK refresh event");
    await until(()=>invalidations>=6,"Missing complete manual refresh invalidation pair");
    await gate.inspect();check(!gate.getSnapshot().ready,"Late refresh reopened gate");send("refreshed",m.id);return
   }
   if(m.kind==="auto-refresh"){
    await until(()=>invalidations>=6,"Prior manual refresh invalidation incomplete");
    await gate.inspect(true);check(gate.getSnapshot().ready,"Fresh gate not ready before automatic refresh");
    const baseline=events.filter(x=>x==="TOKEN_REFRESHED").length;
    const saved=JSON.parse(localStorage.getItem(storageKey)),near=response(other,30);
    saved.access_token=near.access_token;saved.expires_at=Math.floor(Date.now()/1000)+30;saved.expires_in=30;
    localStorage.setItem(storageKey,JSON.stringify(saved));
    refreshId=7;refreshPending=true;refreshRelease=undefined;
    send("auto-prepared",7,{count:invalidations});
    try{
     await client.auth.startAutoRefresh();
     await until(()=>events.filter(x=>x==="TOKEN_REFRESHED").length>baseline,"No automatic SDK refresh event");
     await client.auth.stopAutoRefresh();
     await until(()=>invalidations>=8,"Missing complete automatic refresh invalidation pair");
     await gate.inspect();check(!gate.getSnapshot().ready,"Automatic refresh reopened sealed authorization");send("auto-refreshed",7);
    }finally{refreshPending=false;refreshRelease?.();await client.auth.stopAutoRefresh()}
    return
   }
   if(m.kind==="release"){check(refreshPending&&refreshRelease,"No pending refresh");refreshRelease();return}
   if(m.kind==="logout"){
    await until(()=>events.includes("SIGNED_OUT")&&invalidations>=10,"No remote SDK logout event and complete invalidation pair");
    check(await read()===null&&!gate.getSnapshot().ready,"Logout left old session");
    check(localStorage.getItem(storageKey)===null,"Session storage not cleared");
    check(unexpected.length===0,"Unexpected SDK HTTP request");send("logged-out",m.id);cleanup();
   }
  }catch(error){send("failure",m.id,{error:String(error)})}
 };
}else{
 const inbox=[],waiters=new Set(),results=[];
 bus.onmessage=e=>{if(e.data?.from==="worker"){inbox.push(e.data);for(const fn of waiters)fn()}};
 function wait(kind,id){
  return new Promise((resolve,reject)=>{
   const find=()=>{const i=inbox.findIndex(m=>(m.kind===kind&&m.id===id)||m.kind==="failure");if(i<0)return;clearTimeout(timer);waiters.delete(find);const m=inbox.splice(i,1)[0];if(m.kind==="failure")reject(Error(m.error));else resolve(m)};
   const timer=setTimeout(()=>{waiters.delete(find);reject(Error("SDK fixture timeout "+kind+" "+id))},8000);
   waiters.add(find);find();
  });
 }
 const report=async v=>{const r=await fetch("/result",{method:"POST",body:JSON.stringify(v)});check(r.ok,"Result rejected")};
 const login=()=>exclusiveAdminAuth(()=>true,async()=>{const r=await client.auth.signInWithPassword({email:"fixture@example.invalid",password:"synthetic-only"});check(!r.error&&adminNativeScope(r.data.session,Date.now())?.key===expectedKey(next),"SDK synthetic login failed or wrong scope")});
 try{
  const ping=setInterval(()=>send("ping",1),100);let ready;
  try{send("ping",1);ready=await wait("ready",1)}finally{clearInterval(ping)}
  check(window.top===window&&ready.top,"Expected two top-level pages");results.push("real browser SDK in two top-level pages");
  await login();await requireReleasedLock();send("prime",2);await wait("primed",2);results.push("remote SDK sign-in and verified local scope");
  next=other;await login();await requireReleasedLock();send("replacement",3);await wait("replaced",3);results.push("SDK session replacement rejects old authority");
  // Drain earlier invalidations; wait for this operation's new notification.
  for(let i=inbox.length-1;i>=0;i--)if(inbox[i].kind==="invalidated")inbox.splice(i,1);
  send("refresh",4);await wait("refresh-started",4);
  await exclusiveAdminAuth(()=>true,async()=>{const notice=await wait("invalidated",0);check(notice.count===5&&notice.ready===false,"Remote gate not sealed by current manual refresh")});
  await requireReleasedLock();send("release",4);await wait("refreshed",4);results.push("delayed actual SDK refresh remains sealed");
  send("auto-refresh",7);const prepared=await wait("auto-prepared",7);await wait("refresh-started",7);
  // The worker reports the current invalidation counter; accept only a new signal.
  for(let i=inbox.length-1;i>=0;i--)if(inbox[i].kind==="invalidated"&&inbox[i].count<=prepared.count)inbox.splice(i,1);
  await exclusiveAdminAuth(()=>true,async()=>{const notice=await wait("invalidated",0);check(notice.count===prepared.count+1&&notice.ready===false,"Automatic refresh did not receive fresh invalidation")});
  await requireReleasedLock();send("release",7);await wait("auto-refreshed",7);results.push("actual browser SDK automatic refresh remains sealed");
  await exclusiveAdminAuth(()=>true,async()=>{const r=await client.auth.signOut({scope:"local"});check(!r.error,"SDK signout failed")});
  await requireReleasedLock();send("logout",5);await wait("logged-out",5);check(await read()===null&&localStorage.getItem(storageKey)===null,"Controller session not cleared");
  check(unexpected.length===0,"Unexpected SDK HTTP request");results.push("SDK cross-page logout and storage cleanup");
  await report({ok:true,results});
 }catch(error){await report({ok:false,error:String(error),results})}finally{cleanup()}
}
