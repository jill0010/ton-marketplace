import {assertEquals} from "jsr:@std/assert@1";
import {inspectPaymentEligibility} from "./payment-eligibility.ts";
const id="10000000-0000-4000-8000-000000000231",epoch="10000000-0000-4000-8000-000000000232";
const binding={p_actor:id,p_session:id,p_id:"111",p_verified_at:"2026-12-16T00:00:00Z"};
const reviewId="10000000-0000-4000-8000-000000000233",reviewExpiry=new Date(Date.now()+20000).toISOString();
const body={intent_id:id,purchase_epoch:epoch,price_nano:"20000000000",payment_enabled:true};
const snap={intent_id:id,chat_id:"-100123",chat_type:"channel",username:"example",seller_id:"222",seller_wallet:"0:"+"a".repeat(64),buyer_id:"111",buyer_session:binding.p_session,buyer_verified_at:binding.p_verified_at,buyer_wallet_expires_at:new Date(Date.now()+600000).toISOString(),buyer_wallet:"0:"+"b".repeat(64),recipient_id:"111",recipient_username:"buyer",recipient_verified_at:"2026-12-16T00:00:00Z",recipient_session:binding.p_session,purchase_epoch:epoch,price_nano:body.price_nano,reserve_nano:"200000000",fee_bps:0,policy_revision:id,expires_at:new Date(Date.now()+600000).toISOString(),asset_commitment:"1".repeat(64),admission_address:"0:"+"c".repeat(64),code_hash:"2".repeat(64),data_hash:"3".repeat(64),registry_network:-3,payment_enabled:false,may_broadcast:false};
function fixture(change:Record<string,unknown>={},owner="creator",bot="administrator",first:unknown=snap){
 let reads=0,calls=0;
 return {counts:()=>({reads,calls}),rpc:async(name:string,args:Record<string,unknown>)=>{
  calls++;assertEquals(args.p_id,binding.p_id);
  if(name==="v4_offchain_claim_request")return {data:true,error:null};
  assertEquals(args.p_epoch,epoch);assertEquals(Object.hasOwn(args,"payment_enabled"),false);
  if(name==="v4_offchain_issue_eligibility_review"){assertEquals(args.p_snapshot,snap);return {data:{review_id:reviewId,expires_at:reviewExpiry,payment_enabled:false,may_sign:false,may_broadcast:false},error:null};}
  return {data:calls===2?first:{...snap,...change},error:null};
 },read:async(method:string,params:Record<string,unknown>)=>{
  reads++;
  if(method==="getMe")return {id:333,is_bot:true};
  if(method==="getChat")return {id:-100123,type:"channel",username:"example"};
  return {user:{id:params.user_id},status:params.user_id===333?bot:owner};
 }};
}
Deno.test("disabled gate does no RPC or Telegram read",async()=>{
 const f=fixture();assertEquals((await inspectPaymentEligibility(body,binding,false,f.rpc,"333",f.read)).status,503);assertEquals(f.counts(),{reads:0,calls:0});
});
Deno.test("live owner and unchanged snapshot pass only nonpayable review",async()=>{
 const f=fixture();const r=await inspectPaymentEligibility(body,binding,true,f.rpc,"333",f.read);
 assertEquals(r.status,200);assertEquals(r.body,{success:true,status:"review_passed_nonpayable",intent_id:id,review_id:reviewId,expires_at:reviewExpiry,payment_enabled:false,may_sign:false,may_broadcast:false});assertEquals(f.counts(),{reads:5,calls:4});
});
Deno.test("ownership loss, bot permission loss, missing registry, and changed terms deny",async()=>{
 for(const f of [fixture({},"member"),fixture({},"creator","member"),fixture({price_nano:"21000000000"}),fixture({recipient_verified_at:"changed"}),fixture({recipient_session:epoch}),fixture({buyer_wallet_expires_at:new Date(Date.now()+1).toISOString()}),fixture({policy_revision:epoch}),fixture({admission_address:"0:"+"d".repeat(64)}),fixture({},"creator","administrator",null)]){
  const r=await inspectPaymentEligibility(body,binding,true,f.rpc,"333",f.read);assertEquals(r.status,409);assertEquals(r.body.payment_enabled,false);
 }
});
Deno.test("wrong bot identity and untrusted epoch denied",async()=>{
 const f=fixture();assertEquals((await inspectPaymentEligibility(body,binding,true,f.rpc,"444",f.read)).status,503);
 const g=fixture();assertEquals((await inspectPaymentEligibility({...body,purchase_epoch:"bad"},binding,true,g.rpc,"333",g.read)).status,400);assertEquals(g.counts(),{reads:0,calls:0});
});
Deno.test("review issuance recheck failure never returns success or review ID",async()=>{
 const f=fixture();
 const r=await inspectPaymentEligibility(body,binding,true,async(name,args)=>name==="v4_offchain_issue_eligibility_review"?{data:null,error:null}:await f.rpc(name,args),"333",f.read);
 assertEquals(r.status,409);assertEquals("review_id" in r.body,false);assertEquals(r.body.may_sign,false);
});
