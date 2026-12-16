// P2.2 non-payable preview transport. Called only after verified pilot session.
const actions=new Set(["prepare-offchain-intent","read-offchain-intent","issue-offchain-intent-code","preview-offchain-intent-recipient","confirm-offchain-intent-recipient"]);
export function isPurchaseIntentAction(action:unknown):boolean{return typeof action==="string"&&actions.has(action)}
type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
type Reply={status:number;body:Record<string,unknown>};
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const matches=(v:unknown,pattern:RegExp):v is string=>typeof v==="string"&&pattern.test(v);
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const digest=async(code:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))));
const fail=(status:number,code:string):Reply=>({status,body:{success:false,code,payment_enabled:false,may_broadcast:false}});
const ok=(fields:Record<string,unknown>):Reply=>({status:200,body:{...fields,success:true,available:true,payment_enabled:false,may_broadcast:false}});
export async function purchaseIntentAction(body:Record<string,unknown>,binding:Binding,enabled:boolean,rpc:Rpc):Promise<Reply>{
 if(!enabled)return fail(503,"OFFCHAIN_INTENT_NOT_RELEASED");
 const action=body.action;
 if(!isPurchaseIntentAction(action))return fail(400,"OFFCHAIN_INVALID_INTENT");
 // Identity and wallet binding are checked in the RPC; never spread arbitrary client fields.
 if(action==="prepare-offchain-intent"){
  if(!matches(body.chat_id,/^-[1-9][0-9]{0,19}$/)||!matches(body.price_nano,/^[1-9][0-9]{0,17}$/)||!matches(body.wallet,/^0:[0-9a-f]{64}$/)||!matches(body.recipient,/^[a-z0-9_]{1,32}$/)||!uuid(body.request_id))return fail(400,"OFFCHAIN_INVALID_INTENT");
  const r=await rpc("v4_offchain_prepare_intent",{...binding,p_chat:body.chat_id,p_price:body.price_nano,p_wallet:body.wallet,p_recipient:body.recipient,p_request:body.request_id});
  if(r.error||!r.data)return fail(409,"OFFCHAIN_INTENT_REJECTED");
  return ok({intent:r.data});
 }
 if(action==="read-offchain-intent"||action==="issue-offchain-intent-code"){
  if(!uuid(body.intent_id))return fail(400,"OFFCHAIN_INVALID_INTENT");
  const args={...binding,p_intent:body.intent_id};
  if(action==="read-offchain-intent"){
   const r=await rpc("v4_offchain_read_intent",args);
   if(r.error||!r.data)return fail(404,"OFFCHAIN_INTENT_UNAVAILABLE");
   return ok({intent:r.data});
  }
  const rate=await rpc("v4_offchain_claim_request",{p_id:binding.p_id});
  if(rate.error||rate.data!==true)return fail(429,"OFFCHAIN_RETRY_LATER");
  const code=hex(crypto.getRandomValues(new Uint8Array(32)));
  const r=await rpc("v4_offchain_issue_intent_code",{...args,p_digest:await digest(code)});
  if(r.error||r.data!==true)return fail(409,"OFFCHAIN_INTENT_UNAVAILABLE");
  // Returned once, never logged or placed in a URL. Buyer chooses whether to share.
  return ok({recipient_code:code});
 }
 if(!matches(body.recipient_code,/^[0-9a-f]{64}$/))return fail(400,"OFFCHAIN_INVALID_INTENT");
 if(action==="confirm-offchain-intent-recipient"&&body.accept!==true)return fail(400,"OFFCHAIN_EXPLICIT_CONFIRMATION_REQUIRED");
 const args={...binding,p_digest:await digest(body.recipient_code)};
 if(action==="preview-offchain-intent-recipient"){
  const r=await rpc("v4_offchain_preview_intent_recipient",args);
  if(r.error||!r.data)return fail(404,"OFFCHAIN_INTENT_UNAVAILABLE");
  return ok({recipient_preview:r.data});
 }
 const r=await rpc("v4_offchain_confirm_intent_recipient",args);
 if(r.error||r.data!==true)return fail(409,"OFFCHAIN_INTENT_UNAVAILABLE");
 return ok({confirmed:true});
}
