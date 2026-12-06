// S09 optional payment-only finality continuation for the EXISTING VPS
// reconciliation poll. Disabled unless explicitly configured; it does not
// authorize transfers. Raw proof cells are authenticated locally by the
// pinned Mainnet Lite Client, never by a flag in the JSON file.
import {readFileSync,lstatSync,existsSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {finalizeMainnetVerifiedBuyerPayment} from "./v3-mainnet-buyer-payment-finalize.mjs";
import {acquireMainnetBuyerPaymentProof} from "./v3-mainnet-payment-proof-acquire.mjs";
const ROOT="https://qmvvlkierfiogituccbo.supabase.co";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;
const exact=v=>typeof v==="string"&&/^[1-9][0-9]*$/.test(v)?v:
 Number.isSafeInteger(v)&&v>0?String(v):null;
function privateKey(path){
 if(!isAbsolute(path??"")||/testnet/i.test(path))
  throw Error("Pinned private Mainnet service role token file required");
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||
    stat.size<65||stat.size>8192)
  throw Error("Unsafe S09 service role token file");
 const value=readFileSync(path,"utf8").trim();
 if(value.length<64||value.length>8192||!/^[-a-zA-Z0-9._~+/=]+$/.test(value))
  throw Error("Invalid private S09 database token");
 return value;
}
function proofDir(path){
 // Staged proof packages remain optional. Production normally acquires
 // both transactions and their BOCs directly on every unverified order.
 if(path===undefined||path===null||path==="")return null;
 if(!isAbsolute(path??"")||/testnet/i.test(path))
  throw Error("Mainnet proof package directory not pinned");
 const stat=lstatSync(path);
 if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)
  throw Error("S09 proof package directory must be 0700");
 return path;
}
function canonicalBoc(value){
 if(typeof value!=="string"||value.length<12||value.length>45000000||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
  throw Error("Unbounded or malformed Mainnet proof BOC");
 const bytes=Buffer.from(value,"base64");
 if(bytes.toString("base64")!==value||bytes.length>32*1024*1024)
  throw Error("Noncanonical Mainnet proof BOC");
 return bytes;
}
function parseProof(value,account,binary,config){
 if(!value||typeof value!=="object"||value.account!==account||
    !HASH.test(value.transactionHash??"")||!exact(value.transactionLt)||
    typeof value.masterchainBlock!=="string"||typeof value.shardBlock!=="string")
  throw Error("Pinned Mainnet payment transaction proof missing");
 return {
  binary,config,account,
  transactionHash:value.transactionHash,transactionLt:value.transactionLt,
  masterchainBlock:value.masterchainBlock,shardBlock:value.shardBlock,
  masterchainBytes:canonicalBoc(value.masterchainBoc),
  shardBytes:canonicalBoc(value.shardBoc),
 };
}
function readPackage(directory,order,binary,config){
 const path=join(directory,order.id+".json");
 if(!existsSync(path))return null;
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||
    stat.size<100||stat.size>100*1024*1024)
  throw Error("Unsafe or oversized S09 Mainnet payment proof package");
 const pkg=JSON.parse(readFileSync(path,"utf8"));
 if(pkg.schemaVersion!==1||pkg.networkGlobalId!==-239||
    pkg.orderId!==order.orderId||pkg.marketplace!==order.marketplace||
    pkg.buyer!==order.buyer||pkg.paymentTxHash!==order.paymentTxHash||
    pkg.inboundMessageHash!==order.inboundMessageHash)
  throw Error("Mainnet payment proof package order identity conflict");
 const buyerProof=parseProof(pkg.buyerProof,order.buyer,binary,config);
 const marketplaceProof=parseProof(pkg.marketplaceProof,order.marketplace,binary,config);
 if(marketplaceProof.transactionHash!==order.paymentTxHash||
    buyerProof.transactionHash===marketplaceProof.transactionHash)
  throw Error("Wrong Mainnet buyer or Marketplace proof transaction");
 return {buyerProof,marketplaceProof};
}
/** One bounded continuation of indexed observed payments.
 *
 * Every DB row and receipt is reloaded after evidence is staged; the final
 * SQL CAS serializes the payment transition. Missing proof = no write.
 * The Proof JSON cannot authorize anything without native Lite verification.
 */
export async function runMainnetPaymentFinalityOnce({
 serviceRoleTokenFile,proofDirectory,binary,config,fetcher=fetch,
 proofAcquirer=acquireMainnetBuyerPaymentProof
}={}){
 if(!isAbsolute(binary??"")||!isAbsolute(config??"")||
    typeof fetcher!=="function"||typeof proofAcquirer!=="function")
  throw Error("Pinned Mainnet verifier required");
 const dir=proofDir(proofDirectory),token=privateKey(serviceRoleTokenFile);
 const get=async(endpoint)=>{
  if(endpoint.origin!==ROOT||!endpoint.pathname.startsWith("/rest/v1/"))
   throw Error("Unpinned Mainnet order endpoint");
  const response=await fetcher(endpoint.href,{
   method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
   headers:{apikey:token,authorization:"Bearer "+token,accept:"application/json"}
  });
  if(!response?.ok)throw Error("S09 observed payment lookup unavailable");
  const body=await response.json();
  if(!Array.isArray(body)||body.length>5)
   throw Error("Unexpected S09 indexed payment rows");
  return body;
 };
 const ordersUrl=new URL("/rest/v1/marketplace_v3_mainnet_orders",ROOT);
 ordersUrl.searchParams.set("select","id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,price_nano,reserve_nano,payment_state,payment_tx_hash");
 ordersUrl.searchParams.set("network_global_id","eq.-239");
 ordersUrl.searchParams.set("payment_state","eq.observed");
 ordersUrl.searchParams.set("order","updated_at.asc");
 ordersUrl.searchParams.set("limit","5");
 const indexed=await get(ordersUrl);
 let finalized=0,missingProof=0;
 const hydrate=async row=>{
  if(!UUID.test(row?.id??"")||row.network_global_id!==-239||
     !RAW.test(row.marketplace_raw??"")||!RAW.test(row.buyer_wallet_raw??"")||
     !HASH.test(row.payment_tx_hash??""))
   throw Error("Unsafe indexed Mainnet order identity");
  const receiptUrl=new URL("/rest/v1/marketplace_v3_mainnet_receipts",ROOT);
  receiptUrl.searchParams.set("select","account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized");
  receiptUrl.searchParams.set("order_id","eq."+row.id);
  receiptUrl.searchParams.set("evidence_kind","eq.payment_inbound");
  receiptUrl.searchParams.set("limit","5");
  const receipts=await get(receiptUrl);
  if(receipts.length!==1||receipts[0].account_raw!==row.marketplace_raw||
     receipts[0].tx_hash!==row.payment_tx_hash||
     receipts[0].tx_success!==true||receipts[0].recipient_finalized!==false)
   throw Error("Incomplete or conflicting indexed Mainnet payment receipt");
  const rc=receipts[0],price=exact(row.price_nano),reserve=exact(row.reserve_nano);
  if(!HASH.test(rc.message_hash??"")||!price||reserve!=="200000000"||
     !exact(row.chain_order_id)||!exact(row.chain_product_id)||
     !exact(row.payment_query_id)||!exact(rc.lt)||!exact(rc.amount_nano)||
     exact(rc.query_id)!==exact(row.payment_query_id)||
     BigInt(rc.amount_nano)!==BigInt(price)+200000000n)
   throw Error("Unbound observed Mainnet amount, query or receipt");
  return {id:row.id,networkGlobalId:-239,marketplace:row.marketplace_raw,
   buyer:row.buyer_wallet_raw,orderId:exact(row.chain_order_id),
   productId:exact(row.chain_product_id),queryId:exact(row.payment_query_id),
   priceNano:price,reserveNano:reserve,paymentState:row.payment_state,
   paymentTxHash:row.payment_tx_hash,inboundMessageHash:rc.message_hash};
 };
 for(const row of indexed){
  if(row.payment_state!=="observed")
   throw Error("Mainnet finality scanner received non-observed payment");
  const expected=await hydrate(row);
  // Prefer existing private evidence when present; otherwise locate both
  // historical transactions and fetch fresh MC/shard BOCs automatically.
  // All discovery results remain untrusted until the native verifier passes.
  const staged=dir?readPackage(dir,expected,binary,config):null;
  const acquired=staged??await proofAcquirer({order:expected});
  if(!acquired){missingProof++;continue;}
  const proof={
   buyerProof:{...acquired.buyerProof,binary,config},
   marketplaceProof:{...acquired.marketplaceProof,binary,config}
  };
  const result=await finalizeMainnetVerifiedBuyerPayment({
   indexedOrder:expected,...proof,serviceRoleTokenFile,
   endpoint:ROOT+"/rest/v1/rpc/mainnet_s09_finalize_verified_payment",
   getCurrentIndexedOrder:async(orderId)=>{
    if(orderId!==expected.orderId)throw Error("Mainnet order identity mismatch");
    const freshUrl=new URL(ordersUrl);
    freshUrl.searchParams.delete("order");
    freshUrl.searchParams.delete("limit");
    freshUrl.searchParams.set("id","eq."+expected.id);
    const fresh=await get(freshUrl);
    if(fresh.length!==1)throw Error("Observed Mainnet order disappeared");
    return hydrate(fresh[0]);
   },fetcher
  });
  if(result.paymentFinalized!==true||result.orderCompleted!==false)
   throw Error("Invalid Mainnet payment-only finality acknowledgement");
  finalized++;
 }
 return Object.freeze({networkGlobalId:-239,scanned:indexed.length,
  paymentFinalized:finalized,missingProof,maySign:false,mayBroadcast:false});
}
