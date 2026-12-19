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
