// Require an authenticated anonymous actor and an exact, unexpired canonical
// mainnet wallet. Never infer wallet authority from a supplied address.
export function fixedBuyerWallet(user:unknown,rows:unknown,buyer:string,normalize:(s:string)=>string,now:number):boolean{
 try{
  const u=user as {id?:unknown;is_anonymous?:unknown}|null;
  if(!u||typeof u.id!=="string"||u.is_anonymous!==true||!Array.isArray(rows)||rows.length!==1)return false;
  const r=rows[0];
  return typeof r.wallet_identity_id==="string"&&typeof r.wallet_address==="string"&&r.network==="-239"&&typeof r.proof_expires_at==="string"&&Date.parse(r.proof_expires_at)>now&&normalize(r.wallet_address)===buyer;
 }catch{return false}
}

// One exact authenticated native claim and wallet proof observation per HTTP
// request. This is deliberately NOT a database session lock or finality proof.
const nativeUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function fixedBuyerAdmissionKey(user:unknown,claims:unknown,rows:unknown,buyer:string,normalize:(s:string)=>string,now:number):string|null{
 if(!Number.isSafeInteger(now)||now<0||!fixedBuyerWallet(user,rows,buyer,normalize,now))return null;
 const u=user as {id:string},c=claims as {sub?:unknown;session_id?:unknown;aal?:unknown;exp?:unknown}|null;
 if(!c||!nativeUuid.test(u.id)||c.sub!==u.id||typeof c.session_id!=="string"||!nativeUuid.test(c.session_id)||!(c.aal==="aal1"||c.aal==="aal2")||typeof c.exp!=="number"||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.exp*1000)||c.exp*1000<=now)return null;
 const r=(rows as {wallet_identity_id:string;verified_at?:unknown;proof_expires_at:string}[])[0];
 // Persistent proof expiry may be identical after re-verification. Keep the
 // exact server timestamp (including microseconds) in the observed revision.
 if(!nativeUuid.test(r.wallet_identity_id)||typeof r.verified_at!=="string"||!Number.isFinite(Date.parse(r.verified_at))||Date.parse(r.verified_at)>now)return null;
 return JSON.stringify([u.id,c.session_id,c.aal,c.exp,buyer,r.wallet_identity_id,r.verified_at,r.proof_expires_at]);
}
