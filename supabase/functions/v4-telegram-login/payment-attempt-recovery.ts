// Read-only, authenticated recovery. No claim, result write or send action.
type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const flags={payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false} as const;
const deny=(status:number,code:string)=>({status,body:{success:false,code,...flags}});
export async function recoverPaymentAttempts(body:Record<string,unknown>,binding:Binding,enabled:boolean,rpc:Rpc){
 if(!enabled)return deny(503,"OFFCHAIN_ATTEMPT_RECOVERY_NOT_RELEASED");
 if(body.action!=="recover-offchain-payment-attempts"||Object.keys(body).some(k=>k!=="action"&&k!=="chat_id")||typeof body.chat_id!=="string"||!/^-[1-9][0-9]{0,18}$/.test(body.chat_id))return deny(400,"OFFCHAIN_INVALID_RECOVERY");
 try{
  const rate=await rpc("v4_offchain_claim_request",{p_id:binding.p_id});
  if(rate.error||rate.data!==true)return deny(429,"OFFCHAIN_RETRY_LATER");
  const r=await rpc("v4_offchain_list_payment_attempts",{...binding,p_chat:body.chat_id});
  if(r.error||!Array.isArray(r.data)||r.data.length>21)return deny(403,"OFFCHAIN_RECOVERY_UNAVAILABLE");
  const seen=new Set<string>();
  const rows=[];
  for(const item of r.data){
   if(!item||!uuid(item.attempt_id)||!uuid(item.intent_id)||seen.has(item.attempt_id)||!["wallet_response","wallet_rejected","outcome_unknown"].includes(item.state)||typeof item.result_recorded!=="boolean"||(!item.result_recorded&&item.state!=="outcome_unknown")||Object.entries(flags).some(([k,v])=>item[k]!==v))return deny(503,"OFFCHAIN_RECOVERY_UNAVAILABLE");
   seen.add(item.attempt_id);
   rows.push({attempt_id:item.attempt_id,intent_id:item.intent_id,state:item.state,result_recorded:item.result_recorded,...flags});
  }
  return {status:200,body:{success:true,available:true,chat_id:body.chat_id,attempts:rows.slice(0,20),more:rows.length>20,...flags}};
 }catch{return deny(503,"OFFCHAIN_RECOVERY_UNAVAILABLE")}
}
