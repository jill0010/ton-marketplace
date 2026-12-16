import {recoverPaymentAttempts} from "./payment-attempt-recovery.ts";
const binding={p_actor:"actor",p_session:"session",p_id:"123",p_verified_at:"verified"};
const body={action:"recover-offchain-payment-attempts",chat_id:"-1001"};
const flags={payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false};
const row={attempt_id:"10000000-0000-4000-8000-000000000001",intent_id:"10000000-0000-4000-8000-000000000002",state:"outcome_unknown",result_recorded:false,...flags};
function eq(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
Deno.test("recovery disabled and input identity override rejected before RPC",async()=>{
 let n=0;const rpc=async()=>{n++;return {data:true,error:null}};
 eq((await recoverPaymentAttempts(body,binding,false,rpc)).status,503);
 for(const b of [{...body,p_actor:"foreign"},{...body,chat_id:"123"},{...body,action:"claim"}])eq((await recoverPaymentAttempts(b,binding,true,rpc)).status,400);
 eq(n,0);
});
Deno.test("recovery uses trusted binding, strips private fields and rejects unsafe result",async()=>{
 const calls:unknown[]=[];
 const r=await recoverPaymentAttempts(body,binding,true,async(name,args)=>{calls.push({name,args});return {data:name==="v4_offchain_claim_request"?true:[{...row,wallet_boc:"private"}],error:null}});
 eq(r.status,200);eq(calls,[{name:"v4_offchain_claim_request",args:{p_id:"123"}},{name:"v4_offchain_list_payment_attempts",args:{...binding,p_chat:"-1001"}}]);
 eq((r.body as {attempts?:unknown}).attempts,[row]);
 for(const bad of [[{...row,may_retry:true}],[{...row,state:"wallet_response"}],[row,row],null]){
  const r=await recoverPaymentAttempts(body,binding,true,async(name)=>({data:name==="v4_offchain_claim_request"?true:bad,error:null}));if(r.status===200)throw Error("Unsafe recovery accepted");
 }
});
