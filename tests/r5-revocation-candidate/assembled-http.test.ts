// Only disposable CI database. No live auth, wallet, OAuth provider or chain network.
import {createStagingEntry} from "./staging-entry.ts";
import {trustedSdkVerifier} from "./sdk-auth.ts";
import {w5Fixture} from "../../supabase/functions/v4-telegram-login/w5-synthetic-fixture.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
import type {RouterPorts} from "./router.ts";
import {bindRecoverySignal,recoverFromExplicitAction} from "./recovery-signal.ts";
const origin="https://"+r5StagingProofDomain,issuer="https://fixture.invalid/auth/v1";
const a="00000000-0000-4000-8000-000000000071",s="00000000-0000-4000-8000-000000000072";
const ok=(x:unknown,m:string)=>{if(!x)throw Error(m)};
function guard(){
 if(Deno.env.get("PGHOST")!=="127.0.0.1"||Deno.env.get("PGDATABASE")!=="r5_lab"||Deno.env.get("PGUSER")!=="r5_lab"||Deno.env.get("PGPORT")!=="5432"||Deno.env.get("PGSERVICE")||Deno.env.get("PGSERVICEFILE")||Deno.env.get("PGHOSTADDR"))throw Error("Not isolated lab");
}
// All SQL expressions are fixed in the test; scalar values encoded as hex UTF-8, never SQL syntax.
const lit=(v:unknown)=>v===null?"null":"convert_from(decode('"+Array.from(new TextEncoder().encode(String(v)),b=>b.toString(16).padStart(2,"0")).join("")+"','hex'),'UTF8')";
async function sql(q:string,service=true){
 guard();
 const r=await new Deno.Command("psql",{args:["-X","-qAt","-v","ON_ERROR_STOP=1","-c",(service?"set role service_role; ":"")+q],stdout:"piped",stderr:"piped"}).output();
 if(!r.success)throw Error("Synthetic SQL failed");
 return new TextDecoder().decode(r.stdout).trim();
}
const specs:Record<string,[string,string][]> = {
 r5_lookup_live_identity:[["p_actor","uuid"],["p_session","uuid"]],
 r5_oauth_start:[["p_actor","uuid"],["p_session","uuid"],["p_state","text"],["p_verifier","text"],["p_nonce","text"]],
 v4_telegram_login_claim:[["p_actor","uuid"],["p_session","uuid"],["p_state","text"]],
 r5_oauth_finish_profile:[["p_actor","uuid"],["p_session","uuid"],["p_state","text"],["p_id","text"],["p_subject","text"],["p_username","text"],["p_name","text"],["p_picture","text"]],
};
const bind:[string,string][]=[["p_actor","uuid"],["p_session","uuid"],["p_id","text"],["p_verified_at","timestamptz"]];
const attempt:[string,string][]=[...bind,["p_payload","text"]];
for(const k of ["r5_wallet_session_state","r5_close_wallet_session","r5_oauth_logout"])specs[k]=bind;
for(const k of ["r5_issue_test_wallet_attempt","r5_revoke_test_wallet_attempt"])specs[k]=attempt;
specs.v4_offchain_consume_test_wallet_challenge=[...attempt,["p_wallet","text"],["p_timestamp","bigint"]];
const rpc:RouterPorts["rpc"]=async(name,args)=>{
 const spec=specs[name];if(!spec||Object.keys(args).length!==spec.length||spec.some(([k])=>!(k in args)))throw Error("Unexpected synthetic RPC");
 const fn="public."+name+"("+spec.map(([k,t])=>lit(args[k])+"::"+t).join(",")+")";
 const rows=["r5_lookup_live_identity","v4_telegram_login_claim"].includes(name);
 const query=rows?"select coalesce(json_agg(x),'[]'::json)::text from "+fn+" x":"select to_jsonb("+fn+")::text";
 return {data:JSON.parse(await sql(query)),error:null};
};
Deno.test("assembled candidate HTTP, synthetic OAuth, signed fixture proof and real disposable SQL",async()=>{
 guard();await sql("insert into auth.sessions(id,user_id) values("+lit(s)+"::uuid,"+lit(a)+"::uuid)",false);
 const now=()=>Math.ceil(Date.now()/1000);
 let live=true,expired=false;
 const auth={issuer,now,allowedIds:new Set(["123"]),lookupLiveIdentity:async()=>null,verifyJwt:trustedSdkVerifier({
  getClaims:async t=>({data:t==="fixture.owner.fixture"?{claims:{sub:a,session_id:s,iss:issuer,role:"authenticated",aud:"authenticated",exp:now()+(expired?-1:60)}}:null,error:null}),
  getUser:async()=>({data:{user:{id:a}},error:null})
 })};
 const entry=createStagingEntry({environment:"staging",approvedOrigin:origin,identityEnabled:true,oauthEnabled:true,proofEnabled:true,allowW5:true,revokeEnabled:true,closeEnabled:true,auth,rate:async()=>true,oauthRate:async()=>true,scopeLive:async scope=>live&&scope.p_actor===a&&scope.p_session===s,exchangeAndVerify:async(_code,_verifier,nonce)=>({id:"123",sub:"synthetic",nonce}),rpc,checkAccount:async()=>true});
 async function run(body:Record<string,unknown>,status:number){
  const r=await entry(new Request(origin+"/fixture",{method:"POST",headers:{origin,"content-type":"application/json",authorization:"Bearer fixture.owner.fixture"},body:JSON.stringify(body)}));
  const b=await r.json();ok(r.status===status&&b.payment_enabled===false&&b.may_broadcast===false&&b.ownership_transfer_enabled===false,"unexpected HTTP result: "+String(r.status));return b;
 }
 expired=true;await run({action:"start"},403);expired=false;
 const started=await run({action:"start"},200);
 const callback={action:"finish",state:started.state,code:"fixture"};
 await run(callback,200);await run(callback,409);
 live=false;await run({action:"issue-offchain-test-wallet-proof"},403);live=true;
 const first=await run({action:"issue-offchain-test-wallet-proof"},200);
 await run({action:"issue-offchain-test-wallet-proof"},409);
 const f=await w5Fixture({domain:r5StagingProofDomain,fixturePayload:first.payload,fixtureNow:now()});
 const proof={...f,action:"verify-offchain-test-wallet-proof"};
 await run(proof,200);await run(proof,409);
 await run({action:"revoke-offchain-test-wallet-proof",payload:first.payload},200);
 ok((await run({action:"read-r5-wallet-session-state"},200)).state==="ready","not ready");
 await run(proof,409);
 ok(await sql("select count(*) from public.v4_offchain_test_wallet_proofs where payload="+lit(first.payload),false)==="1","proof evidence lost");
 await run({action:"issue-offchain-test-wallet-proof"},200);
 let receiverSealed=0,listener:((e:{data:unknown})=>void)|undefined;
 const signal=bindRecoverySignal({postMessage:m=>listener?.({data:m}),addEventListener:(_,cb)=>{listener=cb},removeEventListener:()=>{listener=undefined},close:()=>{}},()=>{receiverSealed++});
 const recovered=await recoverFromExplicitAction({scope:()=>"synthetic-scope",readState:async()=> (await run({action:"read-r5-wallet-session-state"},200)).state,closeSession:async()=>await run({action:"close-r5-wallet-session"},200),sealLocal:()=>{},exclusive:async<T>(f:()=>Promise<T>)=>f()},signal.notify);
 ok(recovered==="closed"&&receiverSealed===1,"confirmed closure notification");
 signal.dispose();
 ok((await run({action:"read-r5-wallet-session-state"},200)).state==="closed","not closed");
 await run({action:"issue-offchain-test-wallet-proof"},409);
 await run({action:"logout"},200);
 await run({action:"issue-offchain-test-wallet-proof"},403);
 await run({action:"send-transaction"},400);
});
