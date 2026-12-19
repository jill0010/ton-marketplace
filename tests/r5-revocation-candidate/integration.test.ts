import {revokeProof,revokeAction,type Context} from "./server.ts";
import {createRevocationController,type State} from "./client.ts";
const payload="offchain-test-v1:"+"a".repeat(64),body={action:revokeAction,payload};
const binding={p_actor:"fixture-actor",p_session:"fixture-session",p_id:"fixture-telegram",p_verified_at:"fixture-revision"};
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve}}
Deno.test("revoke action uses trusted binding, strict body, origin and explicit opt-in",async()=>{
 let calls=0;
 const c:Context={environment:"staging",origin:"https://fixture.invalid",approvedOrigin:"https://fixture.invalid",revokeEnabled:true,resolveBinding:async()=>binding,rate:async()=>true,rpc:async(name,args)=>{calls++;check(name==="r5_revoke_test_wallet_attempt"&&JSON.stringify(args)===JSON.stringify({...binding,p_payload:payload}),"binding mismatch");return {data:true,error:null}}};
 for(const [b,x,status] of [[body,{...c,environment:"production"},503],[body,{...c,revokeEnabled:false},503],[body,{...c,origin:"https://other.invalid"},403],[{...body,p_session:"fake"},c,400],[body,{...c,resolveBinding:async()=>null},403],[body,{...c,rate:async()=>false},429]] as const)check((await revokeProof(b,x)).status===status,"gate bypass");
 check(calls===0,"unexpected database call");
 const ok=await revokeProof(body,c);check(ok.status===200&&ok.body.code==="R5_REVOKED"&&ok.body.payment_enabled===false&&ok.body.may_broadcast===false&&ok.body.ownership_transfer_enabled===false,"unsafe reply");
 check((await revokeProof(body,{...c,rpc:async()=>({data:false,error:null})})).status===409,"false success");
 check((await revokeProof(body,{...c,rpc:async()=>{throw Error("fixture")}})).status===503,"exception success");
});
Deno.test("disconnect clears UI synchronously, rejects late callbacks and waits for server acknowledgement",async()=>{
 const gate=deferred<{success:boolean;code:string}>();let callback!:(ok:boolean)=>void,closed=0;const states:State[]=[];
 const c=createRevocationController({currentBinding:()=>"A",issue:async()=>payload,connect:(_,cb)=>{callback=cb;return {close:()=>{closed++}}},revoke:()=>gate.promise,onState:s=>states.push(s)});
 await c.start();callback(true);check(c.state()==="verified","not verified");
 const pending=c.disconnect();callback(true);check(c.state()==="revoking"&&closed===1,"stale callback");
 gate.resolve({success:true,code:"R5_REVOKED"});check(await pending&&c.state()==="revoked","no ack");
 callback(true);check(c.state()==="revoked","late callback restored");
});
Deno.test("disconnect during challenge issue revokes late-issued challenge without starting wallet",async()=>{
 const issue=deferred<string>();let connected=0,revoked=0;
 const c=createRevocationController({currentBinding:()=>"A",issue:()=>issue.promise,connect:()=>{connected++;return {close(){}}},revoke:async()=>{revoked++;return {success:true,code:"R5_REVOKED"}},onState:()=>{}});
 const start=c.start();const close=c.disconnect();issue.resolve(payload);await start;
 check(await close&&connected===0&&revoked===1&&c.state()==="revoked","issue cancellation failed");
});
Deno.test("failed revoke blocks reconnect; retry confirms; identity change fails closed",async()=>{
 let n=0,scope="A";
 const c=createRevocationController({currentBinding:()=>scope,issue:async()=>payload,connect:()=>({close(){}}),revoke:async()=>{n++;if(n===1)throw Error("offline");return {success:true,code:"R5_REVOKED"}},onState:()=>{}});
 await c.start();check(!await c.disconnect()&&c.state()==="revocation_unconfirmed","failure hidden");
 let blocked=false;try{await c.start()}catch{blocked=true}check(blocked,"reconnect allowed");
 check(await c.disconnect()&&c.state()==="revoked","retry failed");
 await c.start();scope="B";check(!await c.disconnect()&&n===2&&c.state()==="revocation_unconfirmed","wrong binding request");
});
