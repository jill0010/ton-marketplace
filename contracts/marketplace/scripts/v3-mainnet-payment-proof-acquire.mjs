// S09: automatic, READ-ONLY acquisition of BOTH sides of a buyer payment.
// TON Center v3 and lookupBlock provide untrusted transaction/block locators.
// Their responses NEVER establish finality. The existing native Lite Client
// verifier independently authenticates every returned MC/shard BOC before
// the caller may update an indexed order's payment phase.
import {Address} from "@ton/core";
import {setTimeout as sleep} from "node:timers/promises";
import {fetchMainnetHistoricalTransactionSnapshot} from "./v3-mainnet-masterchain-proof.mjs";

const BASE="https://toncenter.com";
const RAW=/^0:[a-f0-9]{64}$/;
const HASH=/^[a-f0-9]{64}$/;
const DEC=/^[1-9][0-9]{0,19}$/;
const UINT64=(1n<<64n)-1n;
const SEP=/^[A-Fa-f0-9]{16}$/;
function positive(value){
 const str=typeof value==="string"?value:
  Number.isSafeInteger(value)&&value>0?String(value):"";
 if(!DEC.test(str)||BigInt(str)>UINT64)throw Error("Invalid S09 transaction locator LT");
 return str;
}
function uintSeq(value){
 if(!Number.isSafeInteger(value)||value<=0||value>0xffffffff)
  throw Error("Invalid S09 Masterchain or shard block seqno");
 return value;
}
function hashHex(value){
 if(typeof value!=="string")throw Error("Missing S09 hash locator");
 if(HASH.test(value))return value;
 if(/^[A-Za-z0-9+/]{43}=$/.test(value)){
  const buf=Buffer.from(value,"base64");
  if(buf.length===32&&buf.toString("base64")===value)
   return buf.toString("hex");
 }
 throw Error("Invalid Mainnet transaction or message hash");
}
function rawAccount(value){
 if(typeof value!=="string")throw Error("Invalid S09 account locator");
 const address=Address.parse(value);
 if(address.workChain!==0)throw Error("S09 payment must use workchain zero");
 return address.toRawString().toLowerCase();
}
function shardId(value){
 if(typeof value!=="string")throw Error("S09 block shard missing");
 let normalized=value.toUpperCase();
 // v3 block_ref uses 16-digit hex, while lookupBlock implementations may
 // return signed decimal for the same 64-bit shard ID.
 if(/^-?[0-9]{1,20}$/.test(value)&&!SEP.test(value)){
  const numeric=BigInt(value);
  if(numeric<-(1n<<63n)||numeric>=(1n<<63n))
   throw Error("Invalid 64-bit S09 shard ID");
  normalized=BigInt.asUintN(64,numeric).toString(16).toUpperCase().padStart(16,"0");
 }
 if(!SEP.test(normalized))throw Error("Invalid S09 shard ID");
 return normalized;
}
function blockReference(id,expectedWorkchain,expectedShard,expectedSeqno){
 if(!id||id.workchain!==expectedWorkchain||id.seqno!==expectedSeqno)
  throw Error("LookupBlock returned another S09 block identity");
 const shard=shardId(id.shard);
 if(shard!==expectedShard)throw Error("LookupBlock shard identity mismatch");
 function blockHash(value){
  if(typeof value!=="string")throw Error("Missing block hash");
  if(/^[A-Fa-f0-9]{64}$/.test(value))return value.toUpperCase();
  if(!/^[A-Za-z0-9+/]{43}=$/.test(value))throw Error("Bad block hash encoding");
  const buf=Buffer.from(value,"base64");
  if(buf.length!==32||buf.toString("base64")!==value)throw Error("Noncanonical S09 block hash");
  return buf.toString("hex").toUpperCase();
 }
 return `(${expectedWorkchain},${shard},${expectedSeqno}):${blockHash(id.root_hash)}:${blockHash(id.file_hash)}`;
}
export function inspectS09PaymentTransactionLocators({
 order,recipientTransactions,sourceTransactions
}={}){
 if(!order||!RAW.test(order.marketplace??"")||!RAW.test(order.buyer??"")||
    !HASH.test(order.paymentTxHash??"")||!HASH.test(order.inboundMessageHash??"")||
    !Array.isArray(recipientTransactions)||recipientTransactions.length!==1||
    !Array.isArray(sourceTransactions)||sourceTransactions.length>10)
  throw Error("Pinned Mainnet payment locator inputs required");
 const inbound=recipientTransactions[0];
 if(!inbound||rawAccount(inbound.account)!==order.marketplace||
    hashHex(inbound.hash)!==order.paymentTxHash||
    hashHex(inbound.in_msg?.hash)!==order.inboundMessageHash||
    rawAccount(inbound.in_msg?.source)!==order.buyer)
  throw Error("S09 marketplace inbound payment locator mismatch");
 // The transactionsByMessage endpoint itself filters by exact message
 // hash and direction. Its out_msgs display can be incomplete, so never
 // treat that indexer's message list as evidence of cryptographic delivery.
 // Accept exactly ONE buyer-account candidate, then the native verifier
 // MUST prove the actual outbound Cell equals Marketplace's inbound Cell.
 const out=sourceTransactions.filter(tx=>tx&&
  rawAccount(tx.account)===order.buyer);
 if(out.length!==1)throw Error("S09 buyer wallet outbound locator missing or ambiguous");
 const buyer=out[0];
 if(hashHex(buyer.hash)===order.paymentTxHash)
  throw Error("S09 wallet and Marketplace transactions cannot be identical");
 const locate=tx=>{
  if(tx.block_ref?.workchain!==0)
   throw Error("S09 transaction shard workchain mismatch");
  return Object.freeze({
   account:rawAccount(tx.account),
   transactionHash:hashHex(tx.hash),
   transactionLt:positive(tx.lt),
   mcSeqno:uintSeq(tx.mc_block_seqno),
   shardSeqno:uintSeq(tx.block_ref.seqno),
   shard:shardId(tx.block_ref.shard)
  });
 };
 return Object.freeze({buyer:locate(buyer),marketplace:locate(inbound)});
}
export async function acquireMainnetBuyerPaymentProof({
 order,fetcher=fetch,historicalFetcher=fetchMainnetHistoricalTransactionSnapshot,
 toncenterApiKey=process.env.TONCENTER_API_KEY
}={}){
 if(typeof fetcher!=="function"||typeof historicalFetcher!=="function"||
    !order||!RAW.test(order.marketplace??"")||!RAW.test(order.buyer??"")||
    !HASH.test(order.paymentTxHash??"")||!HASH.test(order.inboundMessageHash??""))
  throw Error("Exact indexed Mainnet payment required for proof acquisition");
 if(toncenterApiKey!==undefined&&
    (typeof toncenterApiKey!=="string"||
     !/^[A-Za-z0-9._-]{16,512}$/.test(toncenterApiKey)))
  throw Error("Invalid Mainnet Toncenter API key");
 let lastToncenterRead=0;
 const get=async(path,searchParams)=>{
  // Without a TON Center API key, public endpoints are rate-limited.
  // These read-only requests execute sequentially; throttle the unkeyed
  // path instead of retrying a payment-finality RPC or skipping proof.
  if(!toncenterApiKey&&lastToncenterRead){
   const pause=Math.max(0,1200-(Date.now()-lastToncenterRead));
   if(pause)await sleep(pause);
  }
  lastToncenterRead=Date.now();
  const url=new URL(path,BASE);
  for(const [key,value] of Object.entries(searchParams))url.searchParams.set(key,String(value));
  if(url.origin!==BASE||!["/api/v3/transactions","/api/v3/transactionsByMessage",
     "/api/v2/lookupBlock"].includes(url.pathname))
   throw Error("Unpinned S09 Mainnet proof acquisition endpoint");
  const res=await fetcher(url.href,{
   method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),
   headers:{"accept":"application/json",
    ...(toncenterApiKey?{"X-API-Key":toncenterApiKey}:{})}
  });
  if(!res?.ok)throw Error("S09 Mainnet payment proof discovery unavailable");
  const value=await res.json();
  if(!value||typeof value!=="object"||Array.isArray(value))
   throw Error("Invalid Mainnet payment discovery response");
  return value;
 };
 const recipient=await get("/api/v3/transactions",{
  account:order.marketplace,hash:order.paymentTxHash,limit:2
 });
 const source=await get("/api/v3/transactionsByMessage",{
  msg_hash:order.inboundMessageHash,direction:"out",limit:10
 });
 const locator=inspectS09PaymentTransactionLocators({
  order,recipientTransactions:recipient.transactions,
  sourceTransactions:source.transactions
 });
 const unique=new Map();
 for(const tx of [locator.buyer,locator.marketplace]){
  for(const [workchain,shard,seqno] of [
   [-1,"8000000000000000",tx.mcSeqno],[0,tx.shard,tx.shardSeqno]]){
   const key=`${workchain}:${shard}:${seqno}`;
   if(unique.has(key))continue;
   const signedShard=BigInt.asIntN(64,BigInt("0x"+shard)).toString();
   const b=await get("/api/v2/lookupBlock",{workchain,shard:signedShard,seqno});
   if(b.ok!==true)throw Error("S09 lookupBlock denied exact block identity");
   unique.set(key,blockReference(b.result,workchain,shard,seqno));
  }
 }
 const produce=async tx=>{
  const masterchainBlock=unique.get(`-1:8000000000000000:${tx.mcSeqno}`);
  const shardBlock=unique.get(`0:${tx.shard}:${tx.shardSeqno}`);
  const snapshot=await historicalFetcher({
   account:tx.account,transactionLt:tx.transactionLt,
   masterchainBlock,shardBlock,withAccount:false
  });
  if(snapshot?.networkGlobalId!==-239||snapshot.account!==tx.account||
     snapshot.transactionLt!==tx.transactionLt||
     snapshot.masterchainBlock!==masterchainBlock||
     snapshot.shardBlock!==shardBlock)
   throw Error("Historical Mainnet snapshot transaction identity mismatch");
  // BOC bytes remain UNVERIFIED here. The caller must pass them to the
  // pinned, independent Mainnet Masterchain/shard/native verifier.
  return {
   account:tx.account,transactionLt:tx.transactionLt,
   transactionHash:tx.transactionHash,
   masterchainBlock,shardBlock,
   masterchainBytes:Buffer.from(snapshot.masterchainBoc,"base64"),
   shardBytes:Buffer.from(snapshot.shardBoc,"base64")
  };
 };
 const [buyerProof,marketplaceProof]=await Promise.all([
  produce(locator.buyer),produce(locator.marketplace)
 ]);
 return Object.freeze({buyerProof,marketplaceProof,maySign:false,mayBroadcast:false,
  verified:false});
}
