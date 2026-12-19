import {adminEntryMode,adminWalletLoginError,matchesAdminWalletProof} from "../src/lib/admin-wallet-admission.ts";
const address="0:"+"a".repeat(64),wallet={address,chain:"-239"};
const proof={success:true,verified:true,address,network:"-239"};
function assert(v:boolean,message:string){if(!v)throw Error(message)}
Deno.test("cached formal account does not switch wallet scan into old proof flow",()=>{
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:false,verifiedWallet:false})==="wallet","old account bypassed wallet login");
 assert(adminEntryMode({formalActor:null,recoveryRequested:true,verifiedWallet:true})==="wallet","missing formal account admitted");
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:true,verifiedWallet:false})==="recovery","explicit recovery unavailable");
 assert(adminEntryMode({formalActor:"actor",recoveryRequested:false,verifiedWallet:true})==="workspace","verified login cannot resume");
});
Deno.test("server proof must match current mainnet wallet",()=>{
 assert(matchesAdminWalletProof(proof,wallet),"valid proof rejected");
 for(const s of [null,{...proof,verified:false},{...proof,success:false},{...proof,network:"-3"},{...proof,address:"0:"+"b".repeat(64)}])assert(!matchesAdminWalletProof(s,wallet),"invalid proof accepted");
 assert(!matchesAdminWalletProof(proof,null),"disconnected wallet accepted");
 assert(!matchesAdminWalletProof(proof,{address,chain:"-3"}),"wrong network accepted");
});

Deno.test("only fixed post-proof MFA rejection receives specific help",()=>{
 assert(adminWalletLoginError({success:false,error:"MFA_CODE_REJECTED"}).includes("钱包身份验证已通过"),"specific message missing");
 for(const value of [null,{success:true,error:"MFA_CODE_REJECTED"},{success:false,error:"private provider error"}]){
  const msg=adminWalletLoginError(value);
  assert(!msg.includes("钱包身份验证已通过")&&!msg.includes("private provider error"),"unexpected disclosure");
 }
});

import {adminSessionRejected,adminReadTransient,retryAdminRead} from "../src/lib/admin-session-recovery.ts";
Deno.test("read network failures do not imply logout; auth denials are not retried",async()=>{assert(adminSessionRejected({message:"ADMIN_FAST_SESSION_EXPIRED"}),"expiry ignored");assert(adminSessionRejected({status:403}),"forbidden ignored");assert(!adminSessionRejected({name:"FunctionsFetchError",message:"Failed to send a request to the Edge Function"}),"transport treated as logout");assert(adminReadTransient({name:"FunctionsFetchError"}),"transport not retryable");let calls=0;const r=await retryAdminRead(async()=>({error:++calls===1?{name:"FunctionsFetchError"}:null}),async()=>{});assert(calls===2&&!r.error,"bounded recovery failed");calls=0;await retryAdminRead(async()=>{calls++;return {error:{status:403}}},async()=>{});assert(calls===1,"permission denial retried");calls=0;await retryAdminRead(async()=>{calls++;return {error:{status:503}}},async()=>{});assert(calls===2,"retry was unbounded")});

import {initialAdminSession,legacyAdminAllowed,visibleAdminAdmission,LEGACY_ADMIN_UID} from "../src/lib/admin-session-view.ts";
import {withAdminReadDeadline} from "../src/lib/admin-session-recovery.ts";
Deno.test("shared admission remains independent of route, requires exact actor wallet network and unexpired proof",()=>{const a={actor:LEGACY_ADMIN_UID,address,fast:true};const v={...initialAdminSession,actor:a.actor,formal:"allowed" as const,phase:"ready" as const,admission:a,expiresAt:1000};assert(legacyAdminAllowed(v),"root gate lost");assert(visibleAdminAdmission(v,wallet,999)===a,"shared proof lost");assert(!visibleAdminAdmission(v,wallet,1000),"expired proof shown");assert(!visibleAdminAdmission(v,{address,chain:"-3"},999),"wrong network");assert(!visibleAdminAdmission(v,null,999),"disconnected proof shown");assert(!visibleAdminAdmission({...v,actor:"other"},wallet,999),"other actor reused");assert(!legacyAdminAllowed({...v,actor:"employee"}),"employee elevated");assert(!visibleAdminAdmission({...v,formal:"denied"},wallet,999),"denied proof shown");});
Deno.test("read deadline terminates a stuck request and leaves successful reads unchanged",async()=>{let timed=false;try{await withAdminReadDeadline(()=>new Promise(()=>{}),5)}catch(e){timed=adminReadTransient(e)}assert(timed,"stuck read did not end");assert(await withAdminReadDeadline(async()=>42,100)===42,"successful read lost")});

import {parallelAdminIdentityReads} from "../src/lib/admin-session-recovery.ts";
Deno.test("admin restore starts both authenticated reads concurrently",async()=>{
 let startUser=false,startStatus=false,release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve});
 const result=parallelAdminIdentityReads(async()=>{startUser=true;await wait;return "user"},async()=>{startStatus=true;await wait;return "status"});
 await Promise.resolve();await Promise.resolve();
 assert(startUser&&startStatus,"identity reads serialized");release();
 const r=await result;assert(r.user==="user"&&r.extended==="status","read result lost");
});
Deno.test("parallel restore rejects failure rather than inventing authorization",async()=>{
 let denied=false;try{await parallelAdminIdentityReads(async()=>({verified:true}),async()=>{throw {status:403}})}catch(e){denied=adminSessionRejected(e)}
 assert(denied,"failed server read admitted");
});

import {adminWorkspaceReadMode} from "../src/lib/admin-session-recovery.ts";
Deno.test("workspace retains only a bounded inert snapshot during refresh failure",()=>{
 const base={hasSnapshot:true,remaining:120,unavailable:false,lastSuccessAt:1000,now:1100};
 assert(adminWorkspaceReadMode(base)==="live","healthy workspace hidden");
 assert(adminWorkspaceReadMode({...base,unavailable:true})==="paused","transient refresh unmounted workspace");
 assert(adminWorkspaceReadMode({...base,unavailable:true,now:62000})==="hidden","stale snapshot exceeded bound");
 assert(adminWorkspaceReadMode({...base,unavailable:true,remaining:0})==="hidden","expired session retained");
 assert(adminWorkspaceReadMode({...base,hasSnapshot:false})==="hidden","rejected session retained");
 assert(adminWorkspaceReadMode({...base,unavailable:true,lastSuccessAt:0})==="hidden","unverified snapshot retained");
});

Deno.test("admin admission rejects nonfinite or noninteger clocks and expiry",()=>{
 const a={actor:"fixture-actor",address,fast:true};const v={...initialAdminSession,actor:a.actor,formal:"allowed" as const,phase:"ready" as const,admission:a,expiresAt:1000};
 for(const expiresAt of [Infinity,NaN,1000.5,Number.MAX_SAFE_INTEGER+1])assert(!visibleAdminAdmission({...v,expiresAt},wallet,999),"invalid expiry");
 for(const now of [Infinity,NaN,-1,999.5])assert(!visibleAdminAdmission(v,wallet,now),"invalid clock");
 assert(visibleAdminAdmission(v,wallet,999)===a,"valid clock");
});
