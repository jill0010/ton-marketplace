// P3.2 non-payable server review. No wallet payload or signature.
import {observeChannel,safeTelegramId,isPublicChatType} from "./offchain-channel.ts";
type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
type Read=(method:"getMe"|"getChat"|"getChatMember",body:Record<string,unknown>)=>Promise<Record<string,unknown>|null>;
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const match=(v:unknown,r:RegExp)=>typeof v==="string"&&r.test(v);
const denied=(status:number,code:string)=>({status,body:{success:false,code,payment_enabled:false,may_sign:false,may_broadcast:false}});
const fields=["intent_id","chat_id","chat_type","username","seller_id","seller_wallet","buyer_id","buyer_wallet","buyer_session","buyer_verified_at","buyer_wallet_expires_at","recipient_id","recipient_username","recipient_verified_at","recipient_session","purchase_epoch","price_nano","reserve_nano","fee_bps","policy_revision","expires_at","asset_commitment","admission_address","code_hash","data_hash","registry_network","payment_enabled","may_broadcast"];
function snapshot(v:unknown,b:Binding,body:Record<string,unknown>){
 if(!v||typeof v!=="object"||Array.isArray(v))return null;
 const s=v as Record<string,unknown>;
 if(!fields.every(k=>Object.hasOwn(s,k))||s.intent_id!==body.intent_id||s.purchase_epoch!==body.purchase_epoch||s.price_nano!==body.price_nano||s.buyer_id!==b.p_id||s.buyer_session!==b.p_session||!uuid(s.recipient_session)||s.registry_network!==-3||s.payment_enabled!==false||s.may_broadcast!==false)return null;
 if(typeof s.buyer_verified_at!=="string"||Date.parse(s.buyer_verified_at)!==Date.parse(b.p_verified_at)||typeof s.buyer_wallet_expires_at!=="string"||!(Date.parse(s.buyer_wallet_expires_at)>Date.now()))return null;
 const chat=safeTelegramId(s.chat_id),seller=safeTelegramId(s.seller_id),recipient=safeTelegramId(s.recipient_id);
 if(chat===null||chat>=0||seller===null||seller<=0||recipient===null||recipient<=0||s.seller_id===s.buyer_id||s.seller_id===s.recipient_id||s.seller_wallet===s.buyer_wallet||!isPublicChatType(s.chat_type)||!match(s.username,/^[a-z0-9_]{1,32}$/))return null;
 if(!["seller_wallet","buyer_wallet","admission_address"].every(k=>match(s[k],/^0:[0-9a-f]{64}$/))||!["asset_commitment","code_hash","data_hash"].every(k=>match(s[k],/^[0-9a-f]{64}$/))||typeof s.expires_at!=="string"||!(Date.parse(s.expires_at)>Date.now()))return null;
 return {s,chat,seller,canonical:JSON.stringify(fields.map(k=>s[k]))};
}
export async function inspectPaymentEligibility(body:Record<string,unknown>,binding:Binding,enabled:boolean,rpc:Rpc,clientId:string,read:Read){
 if(!enabled)return denied(503,"OFFCHAIN_ELIGIBILITY_NOT_RELEASED");
 if(!uuid(body.intent_id)||!uuid(body.purchase_epoch)||!match(body.price_nano,/^[1-9][0-9]{0,17}$/))return denied(400,"OFFCHAIN_INVALID_ELIGIBILITY");
 try{
  const rate=await rpc("v4_offchain_claim_request",{p_id:binding.p_id});
  if(rate.error||rate.data!==true)return denied(429,"OFFCHAIN_RETRY_LATER");
  const args={...binding,p_intent:body.intent_id,p_epoch:body.purchase_epoch,p_price:body.price_nano};
  const start=Date.now();
  const first=await rpc("v4_offchain_eligibility_snapshot",args);
  const before=first.error?null:snapshot(first.data,binding,body);
  if(!before)return denied(409,"OFFCHAIN_ELIGIBILITY_REJECTED");
  const bot=await read("getMe",{}),botId=safeTelegramId(bot?.id);
  if(botId===null||botId<=0||String(botId)!==clientId||bot?.is_bot!==true)return denied(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
  if(await observeChannel(before.chat,String(before.s.username),before.seller,botId,read,before.s.chat_type)!=="verified")return denied(409,"OFFCHAIN_LISTING_CHANGED");
  const last=await rpc("v4_offchain_eligibility_snapshot",args);
  const after=last.error?null:snapshot(last.data,binding,body);
  if(!after||after.canonical!==before.canonical||Date.now()-start>30000)return denied(409,"OFFCHAIN_ELIGIBILITY_CHANGED");
  // Server timestamp captured before live check; DB independently bounds it.
  const issued=await rpc("v4_offchain_issue_eligibility_review",{...args,p_snapshot:after.s,p_observed_at:new Date(start).toISOString()});
  const receipt=issued.data as Record<string,unknown>|null;
  if(issued.error||!receipt||!uuid(receipt.review_id)||typeof receipt.expires_at!=="string"||!(Date.parse(receipt.expires_at)>Date.now())||receipt.payment_enabled!==false||receipt.may_sign!==false||receipt.may_broadcast!==false)return denied(409,"OFFCHAIN_ELIGIBILITY_CHANGED");
  return {status:200,body:{success:true,status:"review_passed_nonpayable",intent_id:body.intent_id,review_id:receipt.review_id,expires_at:receipt.expires_at,payment_enabled:false,may_sign:false,may_broadcast:false}};
 }catch{return denied(503,"OFFCHAIN_ELIGIBILITY_UNAVAILABLE")}
}
