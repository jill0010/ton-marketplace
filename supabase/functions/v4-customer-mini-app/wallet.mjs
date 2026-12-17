const actions=new Set(["status","issue","verify","unlink","ads_grant","ads_revoke","ads_read"]);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const address=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x);
const challenge=x=>typeof x==="string"&&/^mini-app-v1:[0-9a-f]{64}$/.test(x);
const nano=x=>typeof x==="string"&&/^[0-9]{1,40}$/.test(x);
const hex=x=>Array.from(x,b=>b.toString(16).padStart(2,"0")).join("");
export function validWalletRequest(w){
 if(!w||!actions.has(w.action))return false;
 return w.action==="verify"?exact(w,["action","network","address","state_init","public_key","proof"])&&
  w.network==="-239"&&address(w.address)&&typeof w.state_init==="string"&&w.state_init.length<=6144&&(w.public_key===null||typeof w.public_key==="string"&&/^[0-9a-f]{64}$/.test(w.public_key))&&
  exact(w.proof,["timestamp","domain","payload","signature"])&&exact(w.proof.domain,["value","lengthBytes"])&&challenge(w.proof.payload):
  exact(w,["action"]);
}
// The database remains authoritative for root/release/quota/session gates.
// Never pass a wallet to read/grant/revoke RPCs from an untrusted browser.
export async function walletAction(body,identity,{rpc,now,verifyProof}){
 const w=body.wallet,action=w.action;
 const session=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(body.initData))));
 let payload=null,wallet=null,timestamp=null;
 if(action==="issue")payload="mini-app-v1:"+hex(crypto.getRandomValues(new Uint8Array(32)));
 if(action==="verify"){
  if(!verifyProof)return {status:503,body:{error:"unavailable"}};
  // Before any expensive BOC parsing, claim the shared quota and check the
  // exact challenge belongs to the signed Telegram launch. Only the verified
  // second RPC may consume it; concurrent retries cannot both succeed.
  const gate=await rpc({p_id:identity.id,p_page:body.page,p_session:session,p_expires:identity.expiresAt,p_action:"preverify",p_payload:w.proof.payload,p_wallet:null,p_timestamp:null});
  if(gate?.disabled===true)return {status:503,body:{error:"wallet_disabled"}};
  if(gate?.denied===true)return {status:403,body:{error:"wallet_denied"}};
  if(gate?.limited===true)return {status:429,body:{error:"rate"}};
  if(gate?.proofAllowed!==true)return {status:409,body:{error:"proof"}};
  try{const p=await verifyProof(w,now());payload=p.payload;wallet=p.wallet;timestamp=p.timestamp}
  catch{return {status:409,body:{error:"proof"}}}
  if(payload!==w.proof.payload||wallet!==w.address||!challenge(payload)||!address(wallet)||!Number.isSafeInteger(timestamp))return {status:409,body:{error:"proof"}};
 }
 if(identity.expiresAt<=now())return {status:401,body:{error:"identity"}};
 const r=await rpc({p_id:identity.id,p_page:body.page,p_session:session,p_expires:identity.expiresAt,p_action:action,p_payload:payload,p_wallet:wallet,p_timestamp:timestamp});
 if(identity.expiresAt<=now())return {status:401,body:{error:"identity"}};
 if(r?.disabled===true)return {status:503,body:{error:"wallet_disabled"}};
 if(r?.denied===true)return {status:403,body:{error:"wallet_denied"}};
 if(r?.limited===true)return {status:429,body:{error:"rate"}};
 if(r?.rejected===true)return {status:409,body:{error:"proof"}};
 if(r?.ready!==true||typeof r.verified!=="boolean"||typeof r.adsAuthorized!=="boolean"||r.adsAuthorized&&!r.verified)return {status:503,body:{error:"unavailable"}};
 const projected={walletActions:true,action,verified:r.verified,adsAuthorized:r.adsAuthorized,expiresAt:identity.expiresAt};
 if(r.verified){
  if(!address(r.wallet)||!Number.isSafeInteger(r.proofExpiresAt)||r.proofExpiresAt<=now()||r.proofExpiresAt>identity.expiresAt)return {status:503,body:{error:"unavailable"}};
  Object.assign(projected,{wallet:r.wallet,proofExpiresAt:r.proofExpiresAt});
 }
 if(action==="issue"){
  if(r.verified||r.payload!==payload)return {status:503,body:{error:"unavailable"}};
  projected.payload=payload;
 }
 if(action==="verify"&&(!r.verified||r.wallet!==wallet||r.adsAuthorized))return {status:503,body:{error:"unavailable"}};
 if(action==="unlink"&&(r.verified||r.adsAuthorized)||action==="ads_revoke"&&r.adsAuthorized)return {status:503,body:{error:"unavailable"}};
 if(action==="ads_read"&&r.adsAuthorized){
  const a=r.ads;
  if(!a||![a.paidNano,a.giftNano,a.couponNano,a.impressions,a.clicks,a.spendNano].every(nano)||!Array.isArray(a.campaigns)||a.campaigns.length>20||typeof a.more!=="boolean")return {status:503,body:{error:"unavailable"}};
  const campaigns=a.campaigns.map(c=>{
   if(!c||typeof c.title!=="string"||c.title.length>200||typeof c.status!=="string"||c.status.length>40)throw Error("Invalid campaign");
   return {title:c.title,status:c.status};
  });
  projected.ads={paidNano:a.paidNano,giftNano:a.giftNano,couponNano:a.couponNano,impressions:a.impressions,clicks:a.clicks,spendNano:a.spendNano,campaigns,more:a.more};
 }
 return {status:200,body:projected};
}
