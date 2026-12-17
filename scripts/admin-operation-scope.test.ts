import {adminTelegramMarker,readAdminTelegramCallback} from "../src/lib/admin-telegram-marker.ts";
import {runWorkspaceRpc,workspaceRpcKind} from "../src/lib/admin-workspace-rpc.ts";
import {runAdminEmailLogin,localRecoveryToken,createAdminRecoveryGrant,runAdminRecoveryWrite} from "../src/lib/admin-email-recovery.ts";
import {v4AdminReadOnlyAction} from "../supabase/functions/_shared/v4-admin-chain-policy.ts";
import {adminNativeScope} from "../src/lib/admin-native-scope.ts";
import {createStrictAuthLock,sdkAuthLockOptions,SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS,type AuthLockRequest} from "../src/lib/strict-auth-lock.ts";
import {sameAdminAuthority,sameAdminLoginOrigin,requireAdminContinuity,adminWalletCurrent,runBoundAdmin,runAdminWalletStep,runAdminVerifiedWrite,validAdminMfaCode,adminControlIntent,readAdminControlSnapshot} from "../src/lib/admin-operation-scope.ts";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333",at=1700000000000;
const session=(id=sid,aal="aal1",exp=at/1000+60,user=actor)=>({user:{id:user,is_anonymous:false},access_token:"x."+btoa(JSON.stringify({sub:user,session_id:id,aal,exp})).replaceAll("=","")+".x"});
const scope=(s:unknown)=>adminNativeScope(s,at);
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m)};
async function rejected(f:()=>Promise<unknown>){let bad=false;try{await f()}catch{bad=true}assert(bad,"stale operation accepted")}
Deno.test("admin origin permits exact valid scope or two absent sessions only",()=>{
 assert(sameAdminLoginOrigin(null,null,at),"fresh login blocked");
 assert(sameAdminLoginOrigin(session(),session(sid,"aal1",at/1000+120),at),"same session refresh blocked");
 for(const s of [null,session(other),session(sid,"aal2"),session(sid,"aal1",at/1000),session(sid,"aal1",at/1000+60,other),{access_token:"bad"}])assert(!sameAdminLoginOrigin(session(),s,at),"changed session accepted");
 assert(!sameAdminLoginOrigin({access_token:"bad"},{access_token:"bad"},at),"invalid session accepted");
});
Deno.test("admin confirmation rejects late results after generation changes",async()=>{
 let live=true,release!:(s:unknown)=>void;const wait=new Promise<unknown>(r=>release=r);
 const work=requireAdminContinuity(scope(session())!,()=>wait,()=>live,()=>at);live=false;release(session());await rejected(()=>work);
});
Deno.test("admin confirmation rejects same actor different session or lower assurance",async()=>{
 const before=scope(session(sid,"aal2"))!;
 for(const next of [session(other,"aal2"),session(sid,"aal1"),null])await rejected(()=>requireAdminContinuity(before,async()=>next,()=>true,()=>at));
 assert(sameAdminAuthority(before,await requireAdminContinuity(before,async()=>session(sid,"aal2",at/1000+120),()=>true,()=>at)),"refresh failed");
});
Deno.test("admin wallet continuity rejects disconnect and network or address switch",()=>{
 const address="0:"+"a".repeat(64);assert(adminWalletCurrent({address,chain:"-239"},address),"valid wallet");
 for(const a of [null,{address,chain:"-3"},{address:"0:"+"b".repeat(64),chain:"-239"}])assert(!adminWalletCurrent(a,address),"wallet changed");
});
Deno.test("expired native session cannot confirm old operation",async()=>{
 await rejected(()=>requireAdminContinuity(scope(session())!,async()=>session(),()=>true,()=>at+60000));
});

Deno.test("bound admin RPC uses refreshed same-session bearer and denies replacement",async()=>{
 const expected=scope(session())!,fresh=session(sid,"aal1",at/1000+180);let sent="";
 await runBoundAdmin(expected,async()=>fresh,()=>true,()=>at,async token=>{sent=token});
 assert(sent===fresh.access_token,"wrong bearer");
 for(const replacement of [session(other),session(sid,"aal2"),null]){
  let writes=0;await rejected(()=>runBoundAdmin(expected,async()=>replacement,()=>true,()=>at,async()=>{writes++}));assert(!writes,"replacement dispatched");
 }
});
Deno.test("bound admin RPC denies delayed result and error after revocation",async()=>{
 for(const error of [false,true]){
  let current=session();const expected=scope(current)!;let release!:()=>void,started!:()=>void;
  const ready=new Promise<void>(r=>started=r),wait=new Promise<void>(r=>release=r);
  const work=runBoundAdmin(expected,async()=>current,()=>true,()=>at,async()=>{started();await wait;if(error)throw Error("old");return true});
  await ready;current=session(other);release();await rejected(()=>work);
 }
});
const address="0:"+"a".repeat(64),nonce="b".repeat(64),text="synthetic identity-only fixture",expiry=new Date(at+60000).toISOString();
function walletFixture(){
 let current:unknown=session(),live=true,statusReads=0,signs=0,submits=0,challenges=0;
 const expected=scope(current)!;
 const d={expected,read:async()=>current,live:()=>live,now:()=>at,mode:"wallet" as const,address,allowExisting:false,
  status:async(_token:string)=>({mode:"wallet",verified:++statusReads>1,expires_at:expiry}),
  challenge:async(_token:string)=>{challenges++;return {nonce,text,wallet:address}},
  sign:async(_text:string)=>{signs++;return {synthetic:true}},
  submit:async(_token:string,_nonce:string,_result:unknown)=>{submits++;return {success:true}}};
 return {d,replace:()=>{current=session(other)},invalidate:()=>{live=false},counts:()=>[statusReads,challenges,signs,submits]};
}
Deno.test("wallet step completes only exact synthetic challenge and verified receipt",async()=>{
 const x=walletFixture();const r=await runAdminWalletStep(x.d);
 assert(r.verified&&x.counts().join(",")==="2,1,1,1","unexpected step sequence");
});
Deno.test("wallet step denies replaced session or wallet before requesting signature",async()=>{
 for(const mode of ["session","wallet"]){
  const x=walletFixture(),original=x.d.challenge;
  x.d.challenge=async token=>{const r=await original(token);if(mode==="session")x.replace();else x.invalidate();return r};
  await rejected(()=>runAdminWalletStep(x.d));assert(x.counts()[2]===0&&x.counts()[3]===0,"stale sign or submit");
 }
});
Deno.test("wallet step denies delayed signature submission after session or wallet replacement",async()=>{
 for(const mode of ["session","wallet"]){
  const x=walletFixture(),original=x.d.sign;
  x.d.sign=async value=>{const r=await original(value);if(mode==="session")x.replace();else x.invalidate();return r};
  await rejected(()=>runAdminWalletStep(x.d));assert(x.counts()[2]===1&&x.counts()[3]===0,"stale receipt submitted");
 }
});
Deno.test("wallet step denies changed mode, wrong wallet or expired receipt",async()=>{
 for(const mode of ["mode","wallet","expired"]){
  const x=walletFixture();
  if(mode==="mode")x.d.status=async()=>({mode:"observe",verified:false,expires_at:expiry});
  if(mode==="wallet")x.d.challenge=async()=>({nonce,text,wallet:"0:"+"c".repeat(64)});
  if(mode==="expired")x.d.status=async()=>({mode:"wallet",verified:true,expires_at:new Date(at).toISOString()});
  await rejected(()=>runAdminWalletStep(x.d));
  if(mode!=="expired")assert(x.counts()[2]===0,"invalid challenge signed");
 }
});

Deno.test("verified admin business write uses original AAL2 session after fresh verification",async()=>{
 const initial=session(sid,"aal2"),fresh=session(sid,"aal2",at/1000+180);let current=initial,verified=0,sent="";
 const r=await runAdminVerifiedWrite({expected:scope(initial)!,read:async()=>current,live:()=>true,now:()=>at,mode:"mfa",verify:async()=>{verified++;current=fresh;return null},dispatch:async token=>{sent=token;return "fixture"}});
 assert(r==="fixture"&&verified===1&&sent===fresh.access_token,"unbound write");
});
Deno.test("verified admin write denies replacement, AAL downgrade or cancellation after verification",async()=>{
 for(const mode of ["replacement","downgrade","cancel"]){
  let current=session(sid,"aal2"),live=true,writes=0;
  await rejected(()=>runAdminVerifiedWrite({expected:scope(current)!,read:async()=>current,live:()=>live,now:()=>at,mode:"mfa",verify:async()=>{if(mode==="replacement")current=session(other,"aal2");else if(mode==="downgrade")current=session();else live=false;return null},dispatch:async()=>{writes++}}));
  assert(writes===0,"stale form dispatched");
 }
});
Deno.test("MFA upgrade requires a fresh snapshot and explicit business submission",async()=>{
 let current=session(),writes=0;
 await rejected(()=>runAdminVerifiedWrite({expected:scope(current)!,read:async()=>current,live:()=>true,now:()=>at,mode:"mfa",verify:async()=>{current=session(sid,"aal2");return null},dispatch:async()=>{writes++}}));
 assert(writes===0,"old AAL1 form promoted");
});
Deno.test("wallet verified business write rejects absent or expired receipt before dispatch",async()=>{
 for(const until of [null,at,at-1]){
  let writes=0;await rejected(()=>runAdminVerifiedWrite({expected:scope(session())!,read:async()=>session(),live:()=>true,now:()=>at,mode:"wallet",verify:async()=>until,dispatch:async()=>{writes++}}));assert(writes===0,"expired wallet receipt dispatched");
 }
});
Deno.test("wallet verified write rejects receipt expiry during final native read",async()=>{
 let now=at,reads=0,writes=0;
 await rejected(()=>runAdminVerifiedWrite({expected:scope(session())!,read:async()=>{if(++reads===2)now=at+1000;return session()},live:()=>true,now:()=>now,mode:"wallet",verify:async()=>at+1000,dispatch:async()=>{writes++}}));assert(writes===0,"expired receipt dispatched");
});

Deno.test("admin MFA input accepts exactly six ASCII digits including leading zero",()=>{
 for(const code of ["012345","000000","987654"])assert(validAdminMfaCode(code),"valid MFA code rejected");
 for(const code of ["12345","1234567","\\dddddd","12345a","１２３４５６"," 123456",null,123456])assert(!validAdminMfaCode(code),"invalid MFA code accepted");
});
const controlFixture=()=>({revision:7,paused:["checkout"],updated_at:"2026-01-01T00:00:00Z"});
Deno.test("admin control intent freezes exact revision target direction and reason before verification",()=>{
 const source=controlFixture(),intent=adminControlIntent(source,"checkout"," synthetic reason ","RESUME",sid);
 source.revision=8;source.paused.length=0;
 assert(Object.isFrozen(intent)&&intent.revision===7&&intent.scope==="checkout"&&!intent.paused&&intent.reason==="synthetic reason"&&intent.confirmation==="RESUME","control intent changed");
});
Deno.test("admin control intent rejects mismatched confirmation malformed target and revision",()=>{
 for(const [state,key,word] of [[controlFixture(),"checkout","PAUSE"],[controlFixture(),"item:invalid","PAUSE"],[{...controlFixture(),revision:-1},"all","PAUSE"]] as const){
  let failed=false;try{adminControlIntent(state as ReturnType<typeof controlFixture>,key,"synthetic reason",word,sid)}catch{failed=true}assert(failed,"invalid control intent");
 }
});
Deno.test("admin control snapshot rejects malformed metadata",()=>{
 for(const bad of [null,{revision:1,paused:[1],updated_at:"now"},{revision:1.5,paused:[],updated_at:"now"}]){
  let failed=false;try{readAdminControlSnapshot(bad)}catch{failed=true}assert(failed,"bad snapshot accepted");
 }
});
Deno.test("admin control frozen intent cannot dispatch after verification invalidation",async()=>{
 const intent=adminControlIntent(controlFixture(),"checkout","synthetic reason","RESUME",sid);let live=true,writes=0;
 await rejected(()=>runAdminVerifiedWrite({expected:scope(session(sid,"aal2"))!,read:async()=>session(sid,"aal2"),live:()=>live,now:()=>at,mode:"mfa",verify:async()=>{live=false;return null},dispatch:async()=>{writes++;return intent}}));
 assert(writes===0,"revoked control dispatched");
});

Deno.test("strict SDK Auth lock refuses unavailable and null grants without unlocked fallback",async()=>{
 let calls=0;
 const optionsSeen:unknown[]=[];
 const request:AuthLockRequest=async(_name,options,run)=>{optionsSeen.push(options);return run(null)};
 const lock=createStrictAuthLock(request,()=>Error("busy"));
 for(const timeout of [0,-1,100])await rejected(()=>lock("lock:synthetic",timeout,async()=>{calls++}));
 assert(calls===0,"callback ran without lock");
 assert(JSON.stringify(optionsSeen).includes("ifAvailable")&&!JSON.stringify(optionsSeen).includes("steal"),"wrong lock policy");
});
Deno.test("strict SDK Auth lock never invokes callback after acquisition timeout",async()=>{
 let calls=0,grants=0;
 const request:AuthLockRequest=async(_name,options,run)=>{
  const signal=options.signal;if(!signal)throw Error("missing signal");
  await new Promise<void>(resolve=>{if(signal.aborted)resolve();else signal.addEventListener("abort",()=>resolve(),{once:true})});
  grants++;return run({name:"late"});
 };
 const lock=createStrictAuthLock(request,()=>Error("busy"));
 await rejected(()=>lock("lock:synthetic",1,async()=>{calls++}));
 assert(calls===0&&grants===1,"late grant bypassed cancellation");
});
Deno.test("strict SDK Auth lock preserves callback results and failures without retry",async()=>{
 let calls=0,requests=0;
 const request:AuthLockRequest=async(_name,options,run)=>{requests++;assert(options.mode==="exclusive"&&!("steal" in options),"unsafe lock options");return run({name:"held"})};
 const lock=createStrictAuthLock(request,()=>Error("busy"));
 assert(await lock("lock:synthetic",0,async()=>{calls++;return 42})===42,"wrong result");
 const failure=Error("synthetic operation failed");
 let caught:unknown;try{await lock("lock:synthetic",100,async()=>{calls++;throw failure})}catch(e){caught=e}
 assert(caught===failure&&calls===2&&requests===2,"failure retried or masked");
});

Deno.test("strict SDK options explicitly supply pinned default and preserve invalid timeout denial",async()=>{
 let requests=0;
 const request:AuthLockRequest=async(name,options,run)=>{requests++;assert(name==="lock:synthetic"&&!!options.signal,"wrong lock request");return run({name})};
 const lock=createStrictAuthLock(request,()=>Error("busy")),config=sdkAuthLockOptions(lock);
 assert(config.lock===lock&&config.lockAcquireTimeout===SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS&&config.lockAcquireTimeout===5000,"SDK default not explicit");
 assert(await config.lock("lock:synthetic",config.lockAcquireTimeout,async()=>true),"valid options failed");
 for(const invalid of [undefined,NaN,Infinity,-Infinity])await rejected(()=>lock("lock:synthetic",invalid as number,async()=>{throw Error("must not run")}));
 assert(requests===1,"invalid timeout reached lock manager");
});

Deno.test("V4 chain administration accepts only exact read actions during NO_GO",()=>{
 for(const action of ["v4-admin-chain-state","v4-admin-custody"])assert(v4AdminReadOnlyAction(action),"read denied");
 for(const action of ["v4-admin-chain-prepare","v4-admin-custody-prepare","v4-admin-rate-prepare","v4-admin-chain-state ","V4-admin-custody","",null,{},["v4-admin-custody"]])assert(!v4AdminReadOnlyAction(action),"non-read action accepted");
});

const emailCandidate=(id=sid,who=actor)=>({...session(id,"aal1",at/1000+60,who),refresh_token:"synthetic-refresh"});
Deno.test("isolated email authentication denies wrong actor without replacing or signing out formal session",async()=>{
 let installs=0;
 await rejected(()=>runAdminEmailLogin({actor,read:async()=>session(),live:()=>true,now:()=>at,authenticate:async()=>emailCandidate(other,other),establish:async()=>{installs++;return session(other)}}));
 assert(installs===0,"wrong actor reached formal storage");
});
Deno.test("email candidate cannot replace a changed origin or revoked component",async()=>{
 for(const mode of ["replacement","revoked"]){
  let current:unknown=session(),live=true,installs=0;
  await rejected(()=>runAdminEmailLogin({actor,read:async()=>current,live:()=>live,now:()=>at,authenticate:async()=>{if(mode==="replacement")current=session(other);else live=false;return emailCandidate(other)},establish:async()=>{installs++;return session(other)}}));
  assert(installs===0,"stale login established");
 }
});
Deno.test("email login requires same exact established session and accepts a fresh valid candidate",async()=>{
 let current:unknown=null,installs=0;
 const candidate=emailCandidate();
 const result=await runAdminEmailLogin({actor,read:async()=>current,live:()=>true,now:()=>at,authenticate:async()=>candidate,establish:async t=>{assert(t.access_token===candidate.access_token,"wrong candidate token");installs++;current=candidate;return current}});
 assert(result.key===scope(candidate)?.key&&installs===1,"valid candidate failed");
 await rejected(()=>runAdminEmailLogin({actor,read:async()=>current,live:()=>true,now:()=>at,authenticate:async()=>emailCandidate(other),establish:async()=>current}));
});
Deno.test("recovery grant requires exact local callback and PASSWORD_RECOVERY event",()=>{
 const candidate=emailCandidate(),hash="#type=recovery&access_token="+candidate.access_token+"&refresh_token=synthetic";
 assert(localRecoveryToken("/admin/reset-password",hash)===candidate.access_token,"local callback denied");
 for(const h of ["#type=signup&access_token=x&refresh_token=y","#type=recovery&access_token=x&access_token=z&refresh_token=y","#type=recovery&access_token=x"])assert(localRecoveryToken("/admin/reset-password",h)===null,"invalid callback accepted");
 assert(localRecoveryToken("/admin/login",hash)===null,"wrong route accepted");
 const grant=createAdminRecoveryGrant(actor,candidate.access_token,()=>at);
 grant.observe("SIGNED_IN",candidate);grant.observe("INITIAL_SESSION",candidate);assert(!grant.current(),"ordinary session opened recovery");
 grant.observe("PASSWORD_RECOVERY",candidate);assert(grant.current()?.key===scope(candidate)?.key,"recovery not bound");
 grant.observe("TOKEN_REFRESHED",emailCandidate(other));assert(!grant.current(),"replacement retained recovery");
 grant.observe("PASSWORD_RECOVERY",candidate);assert(!grant.current(),"consumed callback reopened");
});
Deno.test("recovery rejects remote or wrong callback, signout and expiration",()=>{
 const candidate=emailCandidate();
 for(const token of [null,"wrong-token"]){const g=createAdminRecoveryGrant(actor,token,()=>at);g.observe("PASSWORD_RECOVERY",candidate);assert(!g.current(),"unbound recovery")}
 let now=at;const g=createAdminRecoveryGrant(actor,candidate.access_token,()=>now);g.observe("PASSWORD_RECOVERY",candidate);now=at+60000;assert(!g.current(),"expired recovery retained");
 const h=createAdminRecoveryGrant(actor,candidate.access_token,()=>at);h.observe("PASSWORD_RECOVERY",candidate);h.observe("SIGNED_OUT",null);assert(!h.current(),"signout retained grant");
});
Deno.test("recovery write uses exact bound bearer and rejects replacement or expired grant before write",async()=>{
 const expected=scope(session())!,fresh=session(sid,"aal1",at/1000+120);let current:unknown=fresh,writes=0;
 await runAdminRecoveryWrite({actor,expected,read:async()=>current,live:()=>true,now:()=>at,update:async token=>{assert(token===fresh.access_token,"wrong bearer");writes++}});
 for(const [next,now] of [[session(other),at],[fresh,at+60000]] as const){current=next;await rejected(()=>runAdminRecoveryWrite({actor,expected,read:async()=>current,live:()=>true,now:()=>now,update:async()=>{writes++}}))}
 assert(writes===1,"stale recovery write dispatched");
});

Deno.test("recovery callback deadline cannot reopen an expired or explicitly sealed grant",()=>{
 const candidate=emailCandidate();let now=at;
 const g=createAdminRecoveryGrant(actor,candidate.access_token,()=>now);
 now=at+15000;g.observe("PASSWORD_RECOVERY",candidate);assert(!g.current(),"late recovery event accepted");
 now=at;g.observe("PASSWORD_RECOVERY",candidate);assert(!g.current(),"clock rollback reopened sealed recovery");
 const h=createAdminRecoveryGrant(actor,candidate.access_token,()=>at);h.invalidate();h.observe("PASSWORD_RECOVERY",candidate);assert(!h.current(),"route exit reopened recovery");
});
Deno.test("workspace RPC denies unknown names and keeps snapshot reads separate from writes",()=>{
 assert(workspaceRpcKind("v4_ops_snapshot")==="read"&&workspaceRpcKind("v4_ops_set_member")==="write","classification wrong");
 for(const name of ["v4_ops_snapshot ","v4_ops_unknown","v4_ops_set_member/../x",""]){let denied=false;try{workspaceRpcKind(name)}catch{denied=true}assert(denied,"unknown RPC accepted")}
});
Deno.test("workspace RPC binds exact bearer and freezes object arguments before await",async()=>{
 const expected=scope(session())!,fresh=session(sid,"aal1",at/1000+120),args={p_id:"synthetic-order",p_revision:1};let dispatches=0,locks=0;
 const exclusive=async<T,>(live:()=>boolean,run:()=>Promise<T>)=>{assert(live(),"invalid operation");locks++;args.p_revision=2;return run()};
 await runWorkspaceRpc({expected,read:async()=>fresh,live:()=>true,now:()=>at},"v4_ops_task_action",args,async(name,body,token)=>{dispatches++;assert(name==="v4_ops_task_action"&&JSON.parse(body).p_revision===1&&token===fresh.access_token,"wrong intent or bearer")},exclusive);
 assert(dispatches===1&&locks===1,"mutation not serialized exactly once");
});
Deno.test("workspace RPC rejects replacement, AAL change and revoked component before dispatch",async()=>{
 const expected=scope(session())!;let writes=0;
 const exclusive=async<T,>(live:()=>boolean,run:()=>Promise<T>)=>{assert(live(),"invalid operation");return run()};
 for(const current of [session(other),session(sid,"aal2"),null])await rejected(()=>runWorkspaceRpc({expected,read:async()=>current,live:()=>true,now:()=>at},"v4_ops_set_member",{},async()=>{writes++},exclusive));
 await rejected(()=>runWorkspaceRpc({expected,read:async()=>session(),live:()=>false,now:()=>at},"v4_ops_task_note",{},async()=>{writes++},exclusive));
 assert(writes===0,"stale write dispatched");
});
Deno.test("workspace RPC rejects delayed results and never retries a write",async()=>{
 const expected=scope(session())!;let live=true,writes=0;
 const exclusive=async<T,>(_live:()=>boolean,run:()=>Promise<T>)=>run();
 await rejected(()=>runWorkspaceRpc({expected,read:async()=>session(),live:()=>live,now:()=>at},"v4_ops_task_note",{},async()=>{writes++;live=false;return true},exclusive));
 assert(writes===1,"write retried");
});

Deno.test("growth workspace RPC exact reads and high risk writes use scoped allowlist",()=>{
 for(const n of ["v4_ops_growth_credit_detail","v4_ops_growth_credit_snapshot","v4_ops_growth_notice_status","v4_ops_growth_payout_snapshot","v4_ops_growth_report","v4_ops_growth_rewards_snapshot","v4_ops_growth_snapshot"])assert(workspaceRpcKind(n)==="read","growth read classification");
 for(const n of ["v4_ops_growth_auto_ads_config","v4_ops_growth_campaign_state","v4_ops_growth_capture_policy","v4_ops_growth_create_campaign","v4_ops_growth_credit_controls","v4_ops_growth_customer_notice_config","v4_ops_growth_discover","v4_ops_growth_discovery_policy","v4_ops_growth_notice_config","v4_ops_growth_payout_config","v4_ops_growth_payout_prepare","v4_ops_growth_reserve","v4_ops_growth_reverse","v4_ops_growth_review","v4_ops_growth_ton_freeze","v4_ops_growth_withdrawal_review"])assert(workspaceRpcKind(n)==="write","growth write classification");
});
Deno.test("growth payout preparation rejects changed native session before any dispatch",async()=>{
 let writes=0;const expected=scope(session())!,exclusive=async<T,>(_live:()=>boolean,run:()=>Promise<T>)=>run();
 await rejected(()=>runWorkspaceRpc({expected,read:async()=>session(other),live:()=>true,now:()=>at},"v4_ops_growth_payout_prepare",{p_revision:1},async()=>{writes++},exclusive));
 assert(writes===0,"stale growth dispatch");
});
Deno.test("administrator Telegram marker contains no bearer and binds exact callback session and AAL",()=>{
 const s=session(),expected=scope(s)!,state="a".repeat(43),m=adminTelegramMarker(state,expected,at),value=JSON.stringify(m),params=new URLSearchParams({state,code:"synthetic-code"});
 assert(!value.includes(s.access_token)&&!value.includes("refresh_token"),"secret in marker");
 assert(readAdminTelegramCallback(value,params,s,at).expected.key===expected.key,"valid marker rejected");
 for(const current of [session(other),session(sid,"aal2"),null]){let denied=false;try{readAdminTelegramCallback(value,params,current,at)}catch{denied=true}assert(denied,"wrong authority accepted")}
});
Deno.test("administrator Telegram marker rejects missing legacy duplicate expired and rollback callback",()=>{
 const s=session(),expected=scope(s)!,state="a".repeat(43),value=JSON.stringify(adminTelegramMarker(state,expected,at)),params=new URLSearchParams({state,code:"synthetic"});
 for(const [v,p,t] of [[null,params,at],[JSON.stringify({state,expires:at+5000}),params,at],[value,new URLSearchParams("state="+state+"&state="+state+"&code=x"),at],[value,params,at+60000],[value,params,at-1]] as const){let denied=false;try{readAdminTelegramCallback(v,p,s,t)}catch{denied=true}assert(denied,"stale or malformed marker accepted")}
});
