// TESTNET Order 1 current Vault getters, read-only diagnostic and fail-closed comparison.
// RPC state is NOT cryptographic proof of historical finality or independent approval.
const address='0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd';
const api='https://testnet.toncenter.com/api/v2/runGetMethod';
const methods={
 status:'reserveVaultStatusV3',
 principal:'reserveVaultPrincipalV3',
 available:'reserveVaultAvailableV3',
 inFlight:'reserveVaultInFlightV3',
 paid:'reserveVaultPaidV3',
 operationId:'reserveVaultOperationV3',
 queryId:'reserveVaultQueryV3',
 dispatchMessageHash:'reserveVaultDispatchMessageHashV3'
};
function asInt(x) {
 if(!Array.isArray(x)||x[0]!=='num'||typeof x[1]!=='string'||!/^(-?0x[\da-f]+|-?\d+)$/i.test(x[1]))throw Error('Unexpected RPC stack number');
 return BigInt(x[1]);
}
async function read(method) {
 for(let attempt=0;attempt<4;attempt++){
  let response;
  try {
   response=await fetch(api,{method:'POST',headers:{'content-type':'application/json',...(process.env.TONCENTER_TESTNET_API_KEY?{'X-API-Key':process.env.TONCENTER_TESTNET_API_KEY}:{})},body:JSON.stringify({address,method,stack:[]}),redirect:'error',signal:AbortSignal.timeout(25000)});
  } catch(e) { if(attempt===3)throw Error(method+' RPC unavailable: '+e.message);await new Promise(r=>setTimeout(r,1000*(attempt+1)));continue; }
  if(!response.ok){
   if(attempt<3&&[429,500,502,503,504].includes(response.status)){await new Promise(r=>setTimeout(r,1000*(attempt+1)));continue;}
   throw Error(method+' RPC HTTP '+response.status);
  }
  const payload=await response.json(),result=payload.result;
  if(payload.ok!==true||result?.exit_code!==0||!Array.isArray(result.stack)||result.stack.length!==1)throw Error(method+' getter not successful');
  return asInt(result.stack[0]);
 }
 throw Error(method+' getter not obtained');
}
const values={};
for(const [field,method] of Object.entries(methods))values[field]=await read(method);
const expected={status:2n,principal:200000000n,available:0n,inFlight:200000000n,paid:0n,operationId:1n,queryId:1n,dispatchMessageHash:BigInt('0x6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee')};
const mismatches=Object.keys(expected).filter(k=>values[k]!==expected[k]);
const archivedDispatch={templateHash:'6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee',actualChainMessageHash:'0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79',bindingProven:false};
const report={networkGlobalId:-3,address,archivedDispatch,provider:'TON Center testnet current-state RPC',state:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,k==='dispatchMessageHash'?v.toString(16).padStart(64,'0'):v.toString()])),expectedOperationAndTemplateMatched:mismatches.length===0,expectedOperationAndDispatchMatched:mismatches.length===0,unmatchedFields:mismatches,authenticatedHistoricalFinality:false,independentSignerApproval:false,maySign:false,mayBroadcast:false,reason:'UNPROVEN_PRE_SEND_TO_ONCHAIN_MESSAGE_HASH_BINDING'};
console.log(JSON.stringify(report,null,2));
if(mismatches.length)throw Error('Current Vault state no longer matches candidate: '+mismatches.join(','));
