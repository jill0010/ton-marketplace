// Read-only TESTNET discovery. Indexer results are untrusted locators.
import {Address} from "@ton/core";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {fetchHistoricalTestnetBlock,normalizeLiteBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
const need=(x,m)=>{if(!x)throw Error(m)};
const raw=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&!/^0:0+$/.test(x);
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const height=x=>{need(Number.isSafeInteger(x)&&x>0&&x<=0xffffffff,"Invalid block height");return x};
function digest(x){
 if(hex(x))return x;
 need(typeof x==="string"&&/^[A-Za-z0-9+/]{43}=$/.test(x),"Invalid hash locator");
 const b=Buffer.from(x,"base64");need(b.length===32&&b.toString("base64")===x&&hex(b.toString("hex")),"Invalid hash locator");return b.toString("hex");
}
function address(x){need(typeof x==="string","Missing account");const a=Address.parse(x).toRawString().toLowerCase();need(raw(a),"Invalid account");return a}
function shard(x){
 need(typeof x==="string","Invalid shard");
 if(/^[0-9a-fA-F]{16}$/.test(x))return x.toUpperCase();
 need(/^-?[0-9]{1,20}$/.test(x),"Invalid shard");const n=BigInt(x);need(n>=-(1n<<63n)&&n<(1n<<64n),"Invalid shard range");
 return BigInt.asUintN(64,n).toString(16).padStart(16,"0").toUpperCase();
}
function row(tx,account){
 need(tx&&address(tx.account)===account&&typeof tx.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(tx.lt)&&BigInt(tx.lt)<(1n<<64n)&&tx.block_ref?.workchain===0,"Invalid transaction locator");
 return Object.freeze({account,lt:tx.lt,hash:digest(tx.hash),masterchainSeqno:height(tx.mc_block_seqno),shardSeqno:height(tx.block_ref.seqno),shard:shard(tx.block_ref.shard)});
}
export function inspectAdmissionDiscovery({networkGlobalId,buyer,admission,transactionHash,messageHash,recipientTransactions,sourceTransactions}={}){
 need(networkGlobalId===-3&&raw(buyer)&&raw(admission)&&buyer!==admission&&hex(transactionHash)&&hex(messageHash),"Invalid discovery target");
 need(Array.isArray(recipientTransactions)&&recipientTransactions.length===1&&Array.isArray(sourceTransactions)&&sourceTransactions.length===1,"Missing or ambiguous transaction path");
 const inbound=recipientTransactions[0],source=sourceTransactions[0],a=row(inbound,admission),b=row(source,buyer);
 need(a.hash===transactionHash&&b.hash!==a.hash&&digest(inbound.in_msg?.hash)===messageHash&&address(inbound.in_msg?.source)===buyer&&address(inbound.in_msg?.destination)===admission,"Inbound locator mismatch");
 need(b.masterchainSeqno<=a.masterchainSeqno,"Regressing transaction anchors");
 // Indexer message lists are advisory. Exact transaction cells are checked next.
 return Object.freeze({buyer:b,admissionTransaction:a,messageHash,networkGlobalId:-3,independentlyAuthenticated:false,mayBroadcast:false});
}
export async function acquireAdmissionPaymentEvidence({target,fetcher=fetch,rawFetcher=fetch,locatorReader}={}){
 need(target?.networkGlobalId===-3&&raw(target.buyer)&&raw(target.admission)&&target.buyer!==target.admission&&hex(target.transactionHash)&&hex(target.messageHash),"Exact testnet target required");
 const reader=locatorReader??createFixtureLocatorReader({fetcher,apiKey:undefined});
 const recipient=await reader.get("/api/v3/transactions",{account:target.admission,hash:target.transactionHash,limit:2});
 const source=await reader.get("/api/v3/transactionsByMessage",{msg_hash:target.messageHash,direction:"out",limit:2});
 const found=inspectAdmissionDiscovery({...target,recipientTransactions:recipient.transactions,sourceTransactions:source.transactions});
 const lookup=async(wc,sh,seq)=>{
  const r=await reader.get("/api/v2/lookupBlock",{workchain:wc,shard:BigInt.asIntN(64,BigInt("0x"+sh)).toString(),seqno:seq});
  need(r.ok===true&&r.result?.seqno===seq,"Block lookup mismatch");
  const id=normalizeLiteBlock(r.result,wc);
  need(id.startsWith("("+wc+","+sh+","+seq+"):") ,"Block shard mismatch");
  return id;
 };
 const acquire=async tx=>{
  const mc=await lookup(-1,"8000000000000000",tx.masterchainSeqno),shardBlock=await lookup(0,tx.shard,tx.shardSeqno);
  const [,masterchainRootHash,masterchainFileHash]=mc.split(":");
  const blockBytes=await fetchHistoricalTestnetBlock({blockId:shardBlock,fetcher:rawFetcher});
  // File/root hashes and account/LT path match BEFORE any native trust decision.
  getExactTransactionCellFromBlock(blockBytes,{account:tx.account,lt:tx.lt,hash:tx.hash,shardBlock,networkGlobalId:-3});
  return {account:tx.account,lt:tx.lt,hash:tx.hash,shardBlock,masterchainSeqno:tx.masterchainSeqno,masterchainRootHash:masterchainRootHash.toLowerCase(),masterchainFileHash:masterchainFileHash.toLowerCase(),blockBytes};
 };
 const buyer=await acquire(found.buyer),admissionTransaction=await acquire(found.admissionTransaction);
 return {networkGlobalId:-3,admission:target.admission,messageHash:target.messageHash,buyer,admissionTransaction,independentlyAuthenticated:false,mayBroadcast:false};
}
