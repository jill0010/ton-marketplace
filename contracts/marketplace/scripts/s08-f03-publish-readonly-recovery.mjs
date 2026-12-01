// Read-only F03-01 recovery after a one-shot TESTNET publish. Never signs,
// broadcasts, or assumes a wallet submission proves durable storage writes.
import {pathToFileURL} from 'node:url';
import {F03_CANDIDATES} from './s08-f03-testnet-account-preflight.mjs';
import {observeF03PublishPostflight} from './s08-f03-listing-publish-evidence.mjs';
const ENDPOINT='https://testnet.toncenter.com/api/v2';
const GETTERS=[
 ['marketplace','nextProductIdV2',[]],
 ['marketplace','nextQueryIdV2',[]],
 ['marketplace','nextOrderIdV3',[]],
 ['marketplace','productStatusV2',[['num','0x1']]],
 ['marketplace','productQueryIdV2',[['num','0x1']]],
 ['marketplace','productEscrowIdV2',[['num','0x1']]],
 ['escrow','escrowIdForQueryV2',[['num','0x1352951']]],
 ['marketplace','productV2',[['num','0x1']]],
 ['escrow','escrowRecordV2',[['num','0x1']]],
];
export async function inspectF03PublishRaw({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
 const output={networkGlobalId:-3,mode:'read-only-raw-recovery',publishPreviouslySubmitted:true,noTransactionSent:true,mainnetApproved:false,getters:{}};
 for(const [role,method,stack] of GETTERS){
  const response=await fetcher(ENDPOINT+'/runGetMethod',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',...(apiKey?{'X-API-Key':apiKey}:{})},body:JSON.stringify({address:F03_CANDIDATES[role],method,stack}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('RPC '+role+'.'+method+' HTTP '+response.status);
  const payload=await response.json();
  if(payload.ok!==true||payload.result?.exit_code!==0||!Array.isArray(payload.result.stack))
   throw Error('RPC '+role+'.'+method+' getter invalid');
  const entries=payload.result.stack;
  // Print only TVM stack element types, counts, and integer values. Do not
  // expose arbitrary BOCs or account data in the GitHub logs.
  output.getters[role+'.'+method]={
   stackLength:entries.length,
   types:entries.map(item=>Array.isArray(item)?String(item[0]):typeof item),
   numeric:entries.map(item=>Array.isArray(item)&&item[0]==='num'?String(item[1]):null),
   tupleSizes:entries.map(item=>Array.isArray(item)&&(item[0]==='tuple'||item[0]==='tvm.Tuple')?(Array.isArray(item[1])?item[1].length:item[1]?.elements?.length??null):null)
  };
 }
 try{
  const proof=await observeF03PublishPostflight({fetcher,apiKey});
  output.fullProof={reservationVerified:proof.reservationVerified,transferAuthorized:false,productId:proof.productId,queryId:proof.queryId,nextProductId:proof.nextProductId,escrowId:proof.escrow?.escrowId};
 }catch(e){
  output.fullProof={reservationVerified:false,blockedReason:e instanceof Error?e.message:String(e)};
 }
 return output;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await inspectF03PublishRaw(),null,2));}
 catch(e){console.error('F03_READONLY_RECOVERY_BLOCKED: '+e.message);process.exitCode=1;}
}
