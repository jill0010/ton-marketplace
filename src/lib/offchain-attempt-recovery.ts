// Nonpayable status projection, no storage or wallet send transport.
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export type RecoveryRow={attempt_id:string;intent_id:string;state:"wallet_response"|"wallet_rejected"|"outcome_unknown";result_recorded:boolean};
export const recoveryFlags={payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false} as const;
export function disabled(x:Record<string,unknown>){return Object.entries(recoveryFlags).every(([k,v])=>x[k]===v)}
export function parseRecoveryRows(value:unknown,max:number):RecoveryRow[]{
 if(!Array.isArray(value)||value.length>max)throw Error("Recovery unavailable");
 const seen=new Set<string>();
 return value.map((a:unknown):RecoveryRow=>{
  if(!a||typeof a!=="object")throw Error("Invalid recovery");
  const x=a as Record<string,unknown>;
  if(!uuid(x.attempt_id)||!uuid(x.intent_id)||seen.has(x.attempt_id)||!disabled(x)||typeof x.result_recorded!=="boolean"||(x.state!=="wallet_response"&&x.state!=="wallet_rejected"&&x.state!=="outcome_unknown")||(!x.result_recorded&&x.state!=="outcome_unknown"))throw Error("Invalid recovery");
  seen.add(x.attempt_id);
  return {attempt_id:x.attempt_id,intent_id:x.intent_id,state:x.state,result_recorded:x.result_recorded};
 });
}
export function parseAttemptRecovery(value:unknown,chat:string){
 if(!value||typeof value!=="object")throw Error("Recovery unavailable");
 const r=value as Record<string,unknown>;
 if(r.success!==true||r.available!==true||r.chat_id!==chat||!disabled(r)||typeof r.more!=="boolean")throw Error("Recovery unavailable");
 const rows=parseRecoveryRows(r.attempts,20);
 if(r.more&&rows.length!==20)throw Error("Invalid recovery page");
 return {rows,more:r.more};
}
// SDK account observation is not verified wallet proof or isolated transport.
export function inspectIsolatedWallet(account:{address:string;chain:string}|null|undefined):"disconnected"|"wrong_network"|"testnet_connected"{
 if(!account)return "disconnected";
 return account.chain==="-3"&&/^0:[0-9a-f]{64}$/.test(account.address)?"testnet_connected":"wrong_network";
}
