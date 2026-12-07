// S09: authenticated, mainnet-only transport to a dedicated Supabase signing service.
// This module never reads or exports a wallet mnemonic and never assumes that
// an HTTP acknowledgement proves the Vault settled on-chain.
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute} from "node:path";
const raw=/^0:[0-9a-f]{64}$/;
const hash=/^[0-9a-f]{64}$/;
const decimal=/^[1-9][0-9]{0,19}$/;
const base64=/^[A-Za-z0-9+/]+={0,2}$/;
const HOST="qmvvlkierfiogituccbo.supabase.co";
const PATH="/functions/v1/v3-mainnet-settlement-sign";
export function createS09SupabaseSettlementTransport({
 endpoint,tokenFile,authorizedSender,fetcher=fetch,chainVersion="v3-mainnet"
}={}){
 if(!["v3-mainnet","v4-mainnet"].includes(chainVersion))throw Error("Invalid Mainnet settlement version");
 const v4=chainVersion==="v4-mainnet";
 const pinnedV4="0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f";
 let url;
 try{url=new URL(endpoint)}catch{throw Error("Invalid S09 Supabase signing endpoint")}
 if(url.protocol!=="https:"||url.hostname!==HOST||url.pathname!==PATH||
    url.port||url.username||url.password||url.search||url.hash)
  throw Error("S09 Supabase signing endpoint not pinned");
 if(!isAbsolute(tokenFile??"")||/testnet/i.test(tokenFile)||
    !raw.test(authorizedSender??"")||typeof fetcher!=="function")
  throw Error("S09 signing transport configuration incomplete");
 const stat=lstatSync(tokenFile);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||
    stat.size<33||stat.size>512)
  throw Error("Unsafe S09 signing transport token");
 const token=readFileSync(tokenFile,"utf8").trim();
 if(token.length<32||token.length>256||/\s/.test(token))
  throw Error("Invalid S09 signing transport token");
 const submit=async record=>{
  if(record?.networkGlobalId!==-239||
     typeof record.orderId!=="string"||!decimal.test(record.orderId)||
     BigInt(record.orderId)>0xffff_ffff_ffff_ffffn||
     !raw.test(record.marketplace??"")||(v4?record.marketplace!==pinnedV4:record.marketplace===pinnedV4)||
     !raw.test(record.vault??"")||
     record.authorizedSender!==authorizedSender||
     !hash.test(record.statementHash??"")||
     ![record.statementBoc,record.signatureBundleBoc,record.bodyBoc].every(
       cell=>typeof cell==="string"&&cell.length>8&&cell.length<32768&&base64.test(cell)
     ))
    throw Error("Unpinned S09 Supabase settlement request");
  const response=await fetcher(url.href,{
   method:"POST",
   headers:{
    authorization:"Bearer "+token,
    "content-type":"application/json",
    "cache-control":"no-store"
   },
   body:JSON.stringify({
    ...(v4?{chain_version:chainVersion}:{}),
    network_global_id:-239,
    order_id:record.orderId,
    marketplace:record.marketplace,
    vault:record.vault,
    authorized_sender:record.authorizedSender,
    statement_hash:record.statementHash,
    statement_boc:record.statementBoc,
    signature_bundle_boc:record.signatureBundleBoc,
    settlement_body_boc:record.bodyBoc
   }),
   redirect:"error",
   signal:AbortSignal.timeout(30000)
  });
  if(!response?.ok)throw Error("S09 Supabase settlement submission rejected");
  const receipt=await response.json();
  if(receipt?.submission_accepted!==true||
     receipt.network_global_id!==-239||(v4&&(receipt.chain_version!==chainVersion||receipt.marketplace!==pinnedV4))||
     receipt.order_id!==record.orderId||
     receipt.statement_hash!==record.statementHash||
     receipt.vault!==record.vault||
     receipt.masterchain_finalized!==false)
    throw Error("S09 Supabase settlement receipt identity mismatch");
  // Submission acknowledgement never confers finality or unlocks retries.
  return Object.freeze({submissionAccepted:true,masterchainFinalized:false});
 };
 // Authenticated read-only gate check: no valid settlement payload or wallet
 // signing. Worker must call it BEFORE making an irreversible local lock.
 submit.preflight=async()=>{
  const response=await fetcher(url.href,{
   method:"POST",
   headers:{
    authorization:"Bearer "+token,
    "content-type":"application/json",
    "cache-control":"no-store"
   },
   body:JSON.stringify({wallet_gate_probe:true,...(v4?{chain_version:chainVersion}:{})}),
   redirect:"error",signal:AbortSignal.timeout(30000)
  });
  if(!response?.ok)throw Error("S09 wallet gate preflight unavailable");
  const result=await response.json();
  if(typeof result?.wallet_available!=="boolean"||
     result.transaction_submitted!==false)
   throw Error("Invalid S09 wallet gate preflight response");
  return result.wallet_available;
 };
 return submit;
}
