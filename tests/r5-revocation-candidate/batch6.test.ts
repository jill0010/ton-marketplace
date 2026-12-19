import {handleCandidateRequest,liveIdentityLookup} from "./integration-http.ts";
import {createCrossTabPage,browserExclusive} from "./cross-tab.ts";
import {fingerprintBinding} from "./recovery-page.ts";
import type {RouterPorts} from "./router.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
const ok=(x:unknown,m:string)=>{if(!x)throw Error(m)};
const a="00000000-0000-4000-8000-000000000061",s="00000000-0000-4000-8000-000000000062",now=1700000000;
const origin="https://"+r5StagingProofDomain;
const row={actor:a,session_id:s,telegram_id:"123",verified_at:new Date((now-10)*1000).toISOString(),expires_at:new Date((now+60)*1000).toISOString(),live:true};
Deno.test("live lookup accepts only exact single verified session row",async()=>{
 const yes=liveIdentityLookup(async(n,args)=>{ok(n==="r5_lookup_live_identity"&&args.p_actor===a&&args.p_session===s,"binding");return {data:[row],error:null}});
 ok(await yes(a,s),"row rejected");
 for(const data of [[],[row,row],[{...row,session_id:a}],[{...row,live:false}],null])ok(await liveIdentityLookup(async()=>({data,error:null}))(a,s)===null,"unsafe row accepted");
});
Deno.test("HTTP candidate rejects wrong origin, oversize, unknown actions and unauthenticated request",async()=>{
 const calls:string[]=[];
 const p:RouterPorts={environment:"staging",approvedOrigin:origin,revokeEnabled:true,closeEnabled:true,proofEnabled:true,allowW5:true,
 auth:{issuer:"https://fixture.invalid/auth/v1",now:()=>now,allowedIds:new Set(["123"]),verifyJwt:async()=>({sub:a,session_id:s,iss:"https://fixture.invalid/auth/v1",aud:"authenticated",role:"authenticated",exp:now+60}),lookupLiveIdentity:async()=>row},
 checkAccount:async()=>false,rate:async()=>true,rpc:async n=>{calls.push(n);return {data:"pending",error:null}}};
 const req=(body:string,over:Record<string,string>={})=>new Request(origin+"/fixture",{method:"POST",body,headers:{origin,"content-type":"application/json",authorization:"Bearer fixture.fixture.fixture",...over}});
 for(const [r,status] of [[req("{}",{origin:"https://wrong.invalid"}),403],[req("x".repeat(17000)),413],[req(JSON.stringify({action:"transfer"})),400],[req(JSON.stringify({action:"read-r5-wallet-session-state"}),{authorization:""}),403]] as const)ok((await handleCandidateRequest(r,p)).status===status,"unsafe request");
 ok(calls.length===0,"unexpected RPC");
 const r=await handleCandidateRequest(req(JSON.stringify({action:"read-r5-wallet-session-state"})),p),b=await r.json();
 ok(r.status===200&&b.state==="pending"&&b.payment_enabled===false&&b.may_broadcast===false&&r.headers.get("cache-control")==="no-store","status response");
 ok(calls.join(",")==="r5_wallet_session_state","dispatch");
});
Deno.test("cross-tab server pending blocks issue even if local marker absent",async()=>{
 const m=new Map<string,string>(),journal={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}};
 const scope=await fingerprintBinding("fixture-scope");let issued=0;let server:"ready"|"pending"="pending";
 const p={currentScope:()=>scope,journal,issue:async()=>{issued++;return "offchain-test-v1:"+"a".repeat(64)},connect:()=>({close(){}}),revoke:async()=>({success:true,code:"R5_REVOKED"}),closeWalletSession:async()=>({success:true,code:"R5_WALLET_SESSION_CLOSED"}),onState:()=>{},serverState:async()=>server,exclusive:async<T>(r:()=>Promise<T>)=>r()};
 const first=createCrossTabPage(p);let denied=false;try{await first.start()}catch{denied=true}
 ok(denied&&issued===0,"server pending bypass");
 server="ready";const second=createCrossTabPage(p);await second.start();ok(issued===1,"issue");
 second.externalChange();ok(second.state()==="recovery_required","external state not sealed");
});

Deno.test("browser lock adapter requires Web Locks and preserves exclusive request",async()=>{
 let called=0,denied=false;
 try{await browserExclusive(async()=>{called++;return true},{})}catch{denied=true}
 ok(denied&&called===0,"unlocked fallback");
 const manager={request:async<T>(name:string,options:{mode:string},cb:()=>Promise<T>)=>{
  ok(name==="r5-wallet-identity-only"&&options.mode==="exclusive","lock configuration");
  return cb();
 }};
 const result=await browserExclusive(async()=>{called++;return "locked"},{locks:manager});
 ok(result==="locked"&&called===1,"locked callback");
});
