import {routeCandidate,type RouterPorts} from "./router.ts";
import {resolveVerifiedBinding} from "./auth.ts";
import {createRevocationController} from "./client.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
const ensure=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const a="00000000-0000-4000-8000-000000000001",s="00000000-0000-4000-8000-000000000002",now=1700000000;
const origin="https://"+r5StagingProofDomain,header="Bearer fixture.fixture.fixture",payload="offchain-test-v1:"+"a".repeat(64);
const claims={sub:a,session_id:s,iss:"https://fixture.invalid/auth/v1",aud:"authenticated",role:"authenticated",exp:now+60};
const ident={actor:a,session_id:s,telegram_id:"123",verified_at:new Date((now-10)*1000).toISOString(),expires_at:new Date((now+60)*1000).toISOString(),live:true};
const auth={issuer:claims.iss,now:()=>now,allowedIds:new Set(["123"]),verifyJwt:async()=>claims,lookupLiveIdentity:async()=>ident};
Deno.test("verified JWT adapter rejects stale, wrong issuer, wrong role and identity mismatch",async()=>{
 ensure(await resolveVerifiedBinding(header,auth),"valid binding rejected");
 for(const p of [{...auth,verifyJwt:async()=>null},{...auth,verifyJwt:async()=>({...claims,exp:now})},{...auth,verifyJwt:async()=>({...claims,iss:"wrong"})},{...auth,verifyJwt:async()=>({...claims,role:"anon"})},{...auth,lookupLiveIdentity:async()=>({...ident,session_id:a})},{...auth,lookupLiveIdentity:async()=>({...ident,live:false})},{...auth,allowedIds:new Set<string>()}])ensure(await resolveVerifiedBinding(header,p)===null,"unsafe binding");
});
Deno.test("candidate router gates all operations and dispatches only approved RPCs",async()=>{
 const calls:string[]=[];
 const p:RouterPorts={environment:"staging",approvedOrigin:origin,revokeEnabled:true,closeEnabled:true,proofEnabled:true,allowW5:true,auth,checkAccount:async()=>false,rate:async()=>true,rpc:async(name)=>{calls.push(name);return {data:true,error:null}}};
 const run=(body:unknown,x=p)=>routeCandidate("POST",origin,header,body,x);
 ensure((await run({action:"send-transaction"})).status===400,"unknown action");
 ensure((await run({action:"close-r5-wallet-session",session_id:a})).status===400,"extra field");
 ensure((await run({action:"issue-offchain-test-wallet-proof"},{...p,proofEnabled:false})).status===503,"default off");
 ensure((await routeCandidate("POST",origin,null,{action:"issue-offchain-test-wallet-proof"},p)).status===403,"missing auth");
 ensure((await routeCandidate("GET",origin,header,{action:"issue-offchain-test-wallet-proof"},p)).status===405,"method");
 ensure((await run({action:"issue-offchain-test-wallet-proof"})).status===200,"issue");
 ensure((await run({action:"revoke-offchain-test-wallet-proof",payload})).status===200,"revoke");
 const close=await run({action:"close-r5-wallet-session"});
 ensure(close.status===200&&close.body.payment_enabled===false&&close.body.may_broadcast===false,"close");
 ensure(calls.join(",")==="r5_issue_test_wallet_attempt,r5_revoke_test_wallet_attempt,r5_close_wallet_session","dispatch mismatch");
});
Deno.test("revoke timeout blocks reconnect, aborts request and ignores late result; retry succeeds",async()=>{
 let n=0,aborted=false,late!:(v:{success:boolean;code:string})=>void;
 const c=createRevocationController({currentBinding:()=>"A",issue:async()=>payload,connect:()=>({close(){}}),revoke:(_,signal)=>{n++;if(n===1){signal?.addEventListener("abort",()=>aborted=true);return new Promise(r=>late=r)}return Promise.resolve({success:true,code:"R5_REVOKED"})},onState:()=>{},timeoutMs:20});
 await c.start();ensure(!await c.disconnect()&&aborted&&c.state()==="revocation_unconfirmed","timeout not closed");
 late({success:true,code:"R5_REVOKED"});await Promise.resolve();
 ensure(c.state()==="revocation_unconfirmed","late ack reopened");
 ensure(await c.disconnect()&&c.state()==="revoked","retry failed");
});
Deno.test("unknown challenge issuance timeout fails closed without guessing identifier",async()=>{
 let called=0,aborted=false,late!:(v:string)=>void;
 const c=createRevocationController({currentBinding:()=>"A",issue:signal=>{signal?.addEventListener("abort",()=>aborted=true);return new Promise(r=>late=r)},connect:()=>{called++;return {close(){}}},revoke:async()=>{called++;return {success:true,code:"R5_REVOKED"}},onState:()=>{},timeoutMs:20});
 await c.start();ensure(aborted&&c.state()==="revocation_unconfirmed","unknown issue not blocked");
 late(payload);await Promise.resolve();ensure(called===0&&!await c.disconnect(),"unknown issue reused");
});
