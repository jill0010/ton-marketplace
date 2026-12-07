// S09 optional payment-only finality continuation for the EXISTING VPS
// reconciliation poll. Disabled unless explicitly configured; it does not
// authorize transfers. Raw proof cells are authenticated locally by the
// pinned Mainnet Lite Client, never by a flag in the JSON file.
import {readFileSync,lstatSync,existsSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {finalizeMainnetVerifiedBuyerPayment} from "./v3-mainnet-buyer-payment-finalize.mjs";
import {acquireMainnetBuyerPaymentProof} from "./v3-mainnet-payment-proof-acquire.mjs";
import {verifyMainnetCompletedOrder,verifyV4MainnetCompletedOrder} from "./v3-mainnet-completed-order-finality.mjs";
const ROOT="https://qmvvlkierfiogituccbo.supabase.co";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;
const exact=v=>typeof v==="string"&&/^[1-9][0-9]*$/.test(v)?v:
 Number.isSafeInteger(v)&&v>0?String(v):null;
function privateKey(path){
 if(!isAbsolute(path??"")||/testnet/i.test(path))
  throw Error("Pinned private Mainnet scoped operator token file required");
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||
    stat.size<65||stat.size>8192)
  throw Error("Unsafe S09 scoped operator token file");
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
 scopedTokenFile,proofDirectory,binary,config,fetcher=fetch,
 proofAcquirer=acquireMainnetBuyerPaymentProof,v4Marketplace=null
}={}){
 if(!isAbsolute(binary??"")||!isAbsolute(config??"")||
    typeof fetcher!=="function"||typeof proofAcquirer!=="function")
  throw Error("Pinned Mainnet verifier required");
 if(v4Marketplace!==null&&(!RAW.test(v4Marketplace)||["0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5","0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"].includes(v4Marketplace)))throw Error("Invalid V4 payment pin");
 const header=v4Marketplace===null?"x-v3-payment-finality-token":"x-v4-payment-finality-token";
 const dir=proofDir(proofDirectory),token=privateKey(scopedTokenFile);
 const GATEWAY=ROOT+"/functions/v1/v3-mainnet-payment-finality";
 const get=async(action,orderId)=>{
  const response=await fetcher(GATEWAY,{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
   headers:{[header]:token,
    "content-type":"application/json","accept":"application/json"},
   body:JSON.stringify(action==="list"?{action:"list"}:
    {action:"get",order_id:orderId})
  });
  if(!response?.ok)throw Error("S09 observed payment lookup unavailable");
  const body=await response.json();
  if(body?.success!==true||body?.networkGlobalId!==-239||
     body.maySign!==false||body.mayBroadcast!==false||
     (v4Marketplace!==null&&(body.chainVersion!=="v4"||body.marketplace!==v4Marketplace))||
     !Array.isArray(body.orders)||body.orders.length>5||
     (action==="get"&&(!body.receipt||body.orders.length!==1)))
   throw Error("Untrusted scoped S09 payment gateway response");
  return body;
 };
 const indexed=(await get("list")).orders;
 let finalized=0,missingProof=0;
 const hydrate=async row=>{
  if(!UUID.test(row?.id??"")||row.network_global_id!==-239||
     !RAW.test(row.marketplace_raw??"")||(v4Marketplace!==null&&row.marketplace_raw!==v4Marketplace)||!RAW.test(row.buyer_wallet_raw??"")||
     !HASH.test(row.payment_tx_hash??""))
   throw Error("Unsafe indexed Mainnet order identity");
  const receipts=await get("get",row.id);
  if(receipts.orders.length!==1||receipts.orders[0].id!==row.id||
     receipts.orders[0].payment_tx_hash!==row.payment_tx_hash||
     receipts.orders[0].marketplace_raw!==row.marketplace_raw||
     receipts.orders[0].buyer_wallet_raw!==row.buyer_wallet_raw||
     exact(receipts.orders[0].chain_order_id)!==exact(row.chain_order_id)||
     exact(receipts.orders[0].payment_query_id)!==exact(row.payment_query_id)||
     receipts.receipt.account_raw!==row.marketplace_raw||
     receipts.receipt.tx_hash!==row.payment_tx_hash||
     receipts.receipt.tx_success!==true||
     receipts.receipt.recipient_finalized!==false)
   throw Error("Incomplete or conflicting indexed Mainnet payment receipt");
  const rc=receipts.receipt,price=exact(row.price_nano),reserve=exact(row.reserve_nano);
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
   indexedOrder:expected,...proof,scopedTokenFile,
   endpoint:GATEWAY,
   getCurrentIndexedOrder:async(orderId)=>{
    if(orderId!==expected.orderId)throw Error("Mainnet order identity mismatch");
    const fresh=await get("get",expected.id);
    if(fresh.orders.length!==1)throw Error("Observed Mainnet order disappeared");
    return hydrate(fresh.orders[0]);
   },fetcher,v4Marketplace
  });
  if(result.paymentFinalized!==true||result.orderCompleted!==false)
   throw Error("Invalid Mainnet payment-only finality acknowledgement");
  finalized++;
 }
 return Object.freeze({networkGlobalId:-239,scanned:indexed.length,
  paymentFinalized:finalized,missingProof,maySign:false,mayBroadcast:false});
}


// Continue the SAME observation service after payment-only proof processing.
// Each completed order is authenticated end to end before any status write.
export async function runMainnetCompletedOrderFinalityOnce({
 scopedTokenFile,binary,config,fetcher=fetch,verifyOrder=verifyMainnetCompletedOrder,v4Deployment=null
}={}){
 if(!isAbsolute(binary??"")||!isAbsolute(config??"")||typeof verifyOrder!=="function")
  throw Error("Pinned Mainnet completed-order proof verifier required");
 const v4=v4Deployment!==null;
 if(v4&&(!RAW.test(v4Deployment.marketplace??"")||!HASH.test(v4Deployment.marketplaceCodeHash??"")||!RAW.test(v4Deployment.treasury??"")||["0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5","0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"].includes(v4Deployment.marketplace)))throw Error("V4 deployment pins required");
 const header=v4?"x-v4-payment-finality-token":"x-v3-payment-finality-token";
 const token=privateKey(scopedTokenFile),endpoint=ROOT+"/functions/v1/v3-mainnet-payment-finality";
 const call=async body=>{
  const res=await fetcher(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
   headers:{[header]:token,"content-type":"application/json","accept":"application/json"},
   body:JSON.stringify(body)});
  if(!res?.ok)throw Error("S09 completed-order finality gateway HTTP "+(res?.status??"unknown"));
  const data=await res.json();
  if(data?.success!==true||data.networkGlobalId!==-239||data.maySign!==false||data.mayBroadcast!==false||
     (v4&&(data.chainVersion!=="v4"||data.marketplace!==v4Deployment.marketplace)))
   throw Error("Invalid Mainnet completed-order gateway response");
  return data;
 };
 const list=(await call({action:"completed_candidates"})).orders;
 if(!Array.isArray(list)||list.length>5)throw Error("Unexpected Mainnet completed-order candidate list");
 let completed=0,rejected=0;
 for(const order of list){
  try{
   if(!UUID.test(order?.id??"")||order.networkGlobalId!==-239)
    throw Error("Unpinned Mainnet completed-order identity");
   if(v4&&order.marketplace!==v4Deployment.marketplace)throw Error("V4 indexed order deployment mismatch");
   const result=await (v4?verifyV4MainnetCompletedOrder({order,binary,config,deployment:v4Deployment}):verifyOrder({order,binary,config}));
   if(result?.statementHash!==order.statementHash||result.maySign!==false||
      result.mayBroadcast!==false||!Array.isArray(result.receipts)||
      (v4 ? (result.chainVersion!=="v4"||result.verifiedCompleted!==true||result.marketplaceCodeHash!==v4Deployment.marketplaceCodeHash||
       !result.feeSnapshot||result.receipts.length!==(result.feeSnapshot.platformReceiptRequired?5:4)) : result.receipts.length!==5))
    throw Error("Incomplete independent Mainnet order finality report");
   const acknowledged=await call({action:"finalize_completed",order_id:order.id,
    claim:{statement_hash:result.statementHash,receipts:result.receipts,...(v4?{fee_snapshot:result.feeSnapshot,marketplace_code_hash:result.marketplaceCodeHash}:{})}});
   if(acknowledged.orderCompleted!==true||acknowledged.orderId!==order.id)
    throw Error("Mainnet completed-order finality acknowledgement mismatch");
   completed++;
  }catch(error){rejected++;console.error("Mainnet completed-order finality rejected:",error.message);}
 }
 return Object.freeze({networkGlobalId:-239,completedScanned:list.length,orderCompleted:completed,
  completedRejected:rejected,maySign:false,mayBroadcast:false});
}
