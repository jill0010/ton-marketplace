import {assertEquals,assert} from "jsr:@std/assert@1";
import {purchaseIntentAction} from "./purchase-intent.ts";
const binding={p_actor:"10000000-0000-4000-8000-000000000211",p_session:"10000000-0000-4000-8000-000000000221",p_id:"999002011",p_verified_at:"2026-12-16T00:00:00Z"};
const id="10000000-0000-4000-8000-000000000231";
Deno.test("closed gate and explicit acceptance never invoke RPC",async()=>{
 let calls=0;
 const rpc=async()=>{calls++;return {data:true,error:null}};
 assertEquals((await purchaseIntentAction({action:"read-offchain-intent",intent_id:id},binding,false,rpc)).status,503);
 assertEquals((await purchaseIntentAction({action:"confirm-offchain-intent-recipient",recipient_code:"a".repeat(64)},binding,true,rpc)).status,400);
 assertEquals(calls,0);
});
Deno.test("prepare passes only trusted identity and validated terms",async()=>{
 const r=await purchaseIntentAction({action:"prepare-offchain-intent",chat_id:"-100999002011",price_nano:"20000000000",wallet:"0:"+"b".repeat(64),recipient:"p22buyer",request_id:id,p_id:"fake",payment_enabled:true},binding,true,async(name,args)=>{
  assertEquals(name,"v4_offchain_prepare_intent");assertEquals(args.p_id,binding.p_id);assertEquals(args.p_price,"20000000000");assertEquals(Object.hasOwn(args,"payment_enabled"),false);
  return {data:{id,status:"prepared",payment_enabled:false,may_broadcast:false},error:null};
 });
 assertEquals(r.status,200);assertEquals(r.body.payment_enabled,false);assertEquals(r.body.may_broadcast,false);
});
Deno.test("recipient code is random, only its digest reaches storage, explicit confirmation consumes",async()=>{
 let stored:unknown;
 const r=await purchaseIntentAction({action:"issue-offchain-intent-code",intent_id:id},binding,true,async(name,args)=>{
  if(name==="v4_offchain_claim_request")return {data:true,error:null};
  assertEquals(name,"v4_offchain_issue_intent_code");stored=args.p_digest;return {data:true,error:null};
 });
 const code=String(r.body.recipient_code);
 assertEquals(r.status,200);assert(/^[0-9a-f]{64}$/.test(code));assert(stored!==code);
 const c=await purchaseIntentAction({action:"confirm-offchain-intent-recipient",recipient_code:code,accept:true},binding,true,async(name,args)=>{
  assertEquals(name,"v4_offchain_confirm_intent_recipient");assertEquals(args.p_digest,stored);assert(!JSON.stringify(args).includes(code));return {data:true,error:null};
 });
 assertEquals(c.body.confirmed,true);assertEquals(c.body.payment_enabled,false);
});
Deno.test("unavailable preview returns no private data",async()=>{
 const r=await purchaseIntentAction({action:"preview-offchain-intent-recipient",recipient_code:"a".repeat(64)},binding,true,async()=>({data:null,error:null}));
 assertEquals(r.status,404);assertEquals(r.body.recipient_preview,undefined);
});
