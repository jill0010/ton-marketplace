import {handleCandidateRequest} from "./integration-http.ts";
import {finishCandidateOAuth} from "./oauth-callback.ts";
import {bindCandidatePageEvents} from "./browser-events.ts";
import {createCrossTabPage} from "./cross-tab.ts";
import {fingerprintBinding} from "./recovery-page.ts";
import type {RouterPorts} from "./router.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
const ok=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const a="00000000-0000-4000-8000-000000000061",s="00000000-0000-4000-8000-000000000062";
const origin="https://"+r5StagingProofDomain;
const now=1700000000;
function ports():RouterPorts{return {environment:"staging",approvedOrigin:origin,revokeEnabled:true,closeEnabled:true,proofEnabled:true,allowW5:true,
 auth:{issuer:"https://fixture.invalid/auth/v1",now:()=>now,allowedIds:new Set(["123"]),verifyJwt:async()=>null,lookupLiveIdentity:async()=>null},checkAccount:async()=>false,rate:async()=>false,rpc:async()=>{throw Error("unexpected RPC")}}}
Deno.test("CORS preflight permits only pinned origin, POST and known headers",async()=>{
 const pre=(o:string,m:string,h:string)=>new Request(origin+"/fixture",{method:"OPTIONS",headers:{origin:o,"access-control-request-method":m,"access-control-request-headers":h}});
 const r=await handleCandidateRequest(pre(origin,"POST","Authorization, Content-Type"),ports());
 ok(r.status===204&&r.headers.get("access-control-allow-origin")===origin&&!r.headers.has("access-control-allow-credentials"),"preflight");
 for(const req of [pre("https://wrong.invalid","POST","authorization"),pre(origin,"GET","authorization"),pre(origin,"POST","x-untrusted")]){
  const bad=await handleCandidateRequest(req,ports());ok(bad.status===403&&!bad.headers.has("access-control-allow-origin"),"preflight bypass");
 }
});
Deno.test("HTTP body timeout cancels stalled input without invoking router",async()=>{
 let cancelled=false;
 const stream=new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode("{"))},cancel(){cancelled=true}});
 const req=new Request(origin+"/fixture",{method:"POST",headers:{origin,"content-type":"application/json"},body:stream});
 const r=await handleCandidateRequest(req,ports(),20);
 ok(r.status===408&&cancelled,"stalled body");
});
Deno.test("OAuth callback wrapper consumes once and rechecks verified scope",async()=>{
 const state="A".repeat(43),verifier="B".repeat(42)+"A",nonce="C".repeat(42)+"A";let claimed=false,finished=0;
 const p={scope:async()=>({p_actor:a,p_session:s}),allowedIds:new Set(["123"]),exchangeAndVerify:async()=>({id:"123",sub:"fixture",nonce}),
 rpc:async(n:string,args:Record<string,unknown>)=>{
  ok(args.p_actor===a&&args.p_session===s,"scope");
  if(n==="v4_telegram_login_claim"){if(claimed)return {data:[],error:null};claimed=true;return {data:[{verifier,nonce}],error:null}}
  ok(n==="r5_oauth_finish_profile"&&args.p_id==="123","finish");finished++;return {data:true,error:null};
 }};
 ok(await finishCandidateOAuth({state,code:"fixture"},p),"valid callback");
 ok(!await finishCandidateOAuth({state,code:"fixture"},p)&&finished===1,"callback replay");
 claimed=false;ok(!await finishCandidateOAuth({state,code:"fixture"},{...p,exchangeAndVerify:async()=>({id:"123",sub:"fixture",nonce:"wrong"})}),"nonce");
 claimed=false;let reads=0;ok(!await finishCandidateOAuth({state,code:"fixture"},{...p,scope:async()=>({p_actor:a,p_session:++reads===1?s:a})})&&finished===1,"scope switch");
});
Deno.test("browser events seal callbacks and clear displayed verification",async()=>{
 const m=new Map<string,string>(),listeners=new Map<string,(e:unknown)=>void>();
 const journal={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}};
 const scope=await fingerprintBinding("fixture");let cb!:(v:boolean)=>void,closed=0;
 const page=createCrossTabPage({currentScope:()=>scope,journal,issue:async()=>"offchain-test-v1:"+"a".repeat(64),connect:(_,f)=>{cb=f;return {close:()=>{closed++}}},revoke:async()=>({success:true,code:"R5_REVOKED"}),closeWalletSession:async()=>({success:true,code:"R5_WALLET_SESSION_CLOSED"}),onState:()=>{},serverState:async()=>"ready",exclusive:async<T>(r:()=>Promise<T>)=>r()});
 const events={addEventListener:(n:string,f:(e:unknown)=>void)=>{listeners.set(n,f)},removeEventListener:(n:string)=>{listeners.delete(n)}};
 const binding=bindCandidatePageEvents(page,events,()=>{});
 await page.start();cb(true);ok(page.state()==="verified","verified");
 listeners.get("storage")?.({key:"unrelated"});ok(page.state()==="verified","unrelated storage");
 listeners.get("storage")?.({key:"r5-wallet-recovery-v1"});cb(true);
 ok(page.state()==="recovery_required"&&closed===1,"late callback");
 await Promise.resolve();binding.dispose();ok(listeners.size===0,"listener leak");
});
