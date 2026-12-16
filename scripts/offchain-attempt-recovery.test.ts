import {parseAttemptRecovery,inspectIsolatedWallet,recoveryFlags as flags} from "../src/lib/offchain-attempt-recovery.ts";
const row={attempt_id:"10000000-0000-4000-8000-000000000001",intent_id:"10000000-0000-4000-8000-000000000002",state:"outcome_unknown",result_recorded:false,...flags};
const response={success:true,available:true,chat_id:"-1001",attempts:[row],more:false,...flags};
function eq(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
Deno.test("recovery projection survives fresh instance and never conveys payment permission",()=>{
 const a=parseAttemptRecovery(response,"-1001"),b=parseAttemptRecovery(structuredClone(response),"-1001");eq(a,b);eq(a.rows[0].state,"outcome_unknown");eq(Object.keys(a.rows[0]).sort(),["attempt_id","intent_id","result_recorded","state"]);
 for(const x of [{...response,chat_id:"-1002"},{...response,may_retry:true},{...response,attempts:[{...row,payment_confirmed:true}]},{...response,attempts:[row,row]}]){
  let denied=false;try{parseAttemptRecovery(x,"-1001")}catch{denied=true}if(!denied)throw Error("Unsafe response");
 }
});
Deno.test("SDK observation refuses mainnet and malformed accounts; no send interface",()=>{
 const address="0:"+"a".repeat(64);eq(inspectIsolatedWallet(null),"disconnected");eq(inspectIsolatedWallet({address,chain:"-239"}),"wrong_network");eq(inspectIsolatedWallet({address:"bad",chain:"-3"}),"wrong_network");eq(inspectIsolatedWallet({address,chain:"-3"}),"testnet_connected");
});
