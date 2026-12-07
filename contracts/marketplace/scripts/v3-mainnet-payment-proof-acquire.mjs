// S09: automatic, READ-ONLY acquisition of BOTH sides of a buyer payment.
// TON Center v3 and lookupBlock provide untrusted transaction/block locators.
// Their responses NEVER establish finality. The existing native Lite Client
// verifier independently authenticates every returned MC/shard BOC before
// the caller may update an indexed order's payment phase.
import {Address, Cell, beginCell, storeMessageRelaxed, loadAccount} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";
import {prepareIndependentSettlement} from "./v3-independent-settlement.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import {fetchMainnetHistoricalTransactionSnapshot,verifyMainnetAnchoredTransaction} from "./v3-mainnet-masterchain-proof.mjs";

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
 toncenterApiKey=process.env.TONCENTER_MAINNET_API_KEY??process.env.TONCENTER_API_KEY,
 sourceWithAccount=false
}={}){
 if(typeof fetcher!=="function"||typeof historicalFetcher!=="function"||typeof sourceWithAccount!=="boolean"||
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
 const produce=async (tx,withAccount=false)=>{
  const masterchainBlock=unique.get(`-1:8000000000000000:${tx.mcSeqno}`);
  const shardBlock=unique.get(`0:${tx.shard}:${tx.shardSeqno}`);
  const snapshot=await historicalFetcher({
   account:tx.account,transactionLt:tx.transactionLt,
   masterchainBlock,shardBlock,withAccount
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
   shardBytes:Buffer.from(snapshot.shardBoc,"base64"),
   ...(withAccount?{accountProofBoc:snapshot.accountProofBoc,accountBoc:snapshot.accountBoc}:{})
  };
 };
 const [buyerProof,marketplaceProof]=await Promise.all([
  produce(locator.buyer,sourceWithAccount),produce(locator.marketplace)
 ]);
 return Object.freeze({buyerProof,marketplaceProof,maySign:false,mayBroadcast:false,
  verified:false});
}


// Recover a candidate c5 preimage ONLY when both original on-chain hash
// commitments match. No guessed serialization can satisfy the signers.
export function recoverCommittedMainnetRefundAction({message,storedTemplateHash,actionListHash,vault}={}){
 if(message?.info?.type!=="internal"||message.info.bounced!==false||
    message.info.bounce!==true||message.info.value.coins!==200000000n||
    !HASH.test(storedTemplateHash??"")||!HASH.test(actionListHash??"")||
    !RAW.test(vault??"")||!message.body||message.init)
  throw Error("Unsupported exact Mainnet reserve refund message");
 const candidates=new Map();
 for(const src of [null,Address.parse(vault)]){
  for(const forceRef of [false,true]){
   const template=beginCell().store(storeMessageRelaxed({
    info:{type:"internal",ihrDisabled:true,bounce:true,bounced:false,src,
     // TVM v12 renamed the VarUInteger16 ihr_fee field to extra_flags.
     // Tolk RichBounce sets both bits (new bounce + full original body).
     // @ton/core retains the legacy property name for the same wire field.
     dest:message.info.dest,value:message.info.value,ihrFee:3n,forwardFee:0n,
     createdLt:0n,createdAt:0},body:message.body
   },{forceRef})).endCell();
   if(beginCell().storeRef(template).endCell().hash().toString("hex")!==storedTemplateHash)continue;
   const c5=beginCell().storeRef(beginCell().endCell()).storeUint(0x0ec3c86d,32)
    .storeUint(1,8).storeRef(template).endCell();
   if(c5.hash().toString("hex")===actionListHash)candidates.set(c5.hash().toString("hex"),c5);
  }
 }
 if(candidates.size!==1)throw Error("Original Mainnet refund action preimage unavailable; never bypass c5 commitment");
 return [...candidates.values()][0].toBoc();
}

// Acquire actual refund dispatch and receipt from the newly indexed order.
// The indexer supplies locators, NOT finality. All four independently
// configured proof verifiers still authenticate the exact chain cells.
export async function acquireMainnetIndexedRefundEvidence({
 order,config,policy,apiKey,fetcher=fetch,
 historicalFetcher=fetchMainnetHistoricalTransactionSnapshot,
 now=Math.floor(Date.now()/1000)
}={}){
 if(order?.networkGlobalId!==-239||order.paymentState!=="finalized"||
    config?.networkGlobalId!==-239||order.marketplace!==config.marketplace||
    !RAW.test(order.buyer??"")||!DEC.test(order.chainOrderId??"")||
    !Number.isSafeInteger(config.epoch)||config.epoch<1||
    !Number.isSafeInteger(policy?.minMasterchainSeqno)||policy.minMasterchainSeqno<1||
    typeof apiKey!=="string"||apiKey.length<16||typeof fetcher!=="function")
  throw Error("Finalized, independently scoped Mainnet order required for refund evidence");
 const get=async(path,params)=>{
  const url=new URL(path,BASE);
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const res=await fetcher(url.href,{method:"GET",headers:{"X-API-Key":apiKey,accept:"application/json"},
   redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!res?.ok)throw Error("Mainnet refund transaction lookup unavailable");
  return await res.json();
 };
 const getter=async(address,method,stack=[])=>{
  const res=await fetcher(BASE+"/api/v3/runGetMethod",{method:"POST",
   headers:{"X-API-Key":apiKey,"content-type":"application/json"},
   body:JSON.stringify({address,method,stack}),redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!res?.ok)throw Error("Mainnet refund getter unavailable: "+method);
  const payload=await res.json(),data=payload?.result??payload;
  if(payload?.ok===false||data?.exit_code!==0||!Array.isArray(data.stack)||data.stack.length!==1)
   throw Error("Invalid Mainnet refund getter: "+method);
  return data.stack[0];
 };
 const entry=await getter(config.marketplace,"marketplaceReserveVaultV3",[{type:"num",value:order.chainOrderId}]);
 if(!["slice","cell"].includes(entry?.type)||typeof entry.value!=="string"||entry.value.length>4096)
  throw Error("Missing Mainnet order Vault");
 const slice=Cell.fromBase64(entry.value).beginParse(),vault=slice.loadAddress().toRawString();
 if(slice.remainingBits||slice.remainingRefs||!RAW.test(vault)||vault===order.buyer)
  throw Error("Invalid Mainnet order Vault");
 const integer=async method=>{
  const e=await getter(vault,method);
  if(e?.type!=="num"||typeof e.value!=="string"||!/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(e.value))
   throw Error("Invalid Vault numeric getter: "+method);
  return BigInt(e.value);
 };
 const [status,operationId,queryId,template]=await Promise.all([
  integer("reserveVaultStatusV3"),integer("reserveVaultOperationV3"),
  integer("reserveVaultQueryV3"),integer("reserveVaultDispatchMessageHashV3")
 ]);
 if(status!==2n||operationId<1n||queryId<1n||template<=0n||template>=(1n<<256n))
  throw Error("Mainnet Vault refund not awaiting independent settlement");
 const storedTemplateHash=template.toString(16).padStart(64,"0");
 const history=await get("/api/v3/transactions",{account:vault,limit:20,sort:"desc"});
 if(!Array.isArray(history?.transactions)||history.transactions.length>20)
  throw Error("Invalid Vault transaction history");
 const messages=[];
 for(const tx of history.transactions){
  if(rawAccount(tx.account)!==vault||!Array.isArray(tx.out_msgs))continue;
  for(const msg of tx.out_msgs){
   if(!msg?.destination||rawAccount(msg.destination)!==order.buyer||
      String(msg.value)!=="200000000")continue;
   messages.push({hash:hashHex(msg.hash),txHash:hashHex(tx.hash)});
  }
 }
 // Retries or ambiguous receipts require explicit review; never select by
 // recency alone and never substitute the purchase transaction for refund.
 if(messages.length!==1)throw Error("Exact unique Vault refund dispatch not yet indexed");
 const msg=messages[0];
 const received=await get("/api/v3/transactionsByMessage",{msg_hash:msg.hash,direction:"in",limit:10});
 const recipients=received?.transactions;
 if(!Array.isArray(recipients)||recipients.length!==1||
    rawAccount(recipients[0].account)!==order.buyer)
  throw Error("Exact buyer reserve receipt not yet indexed");
 const receiptHash=hashHex(recipients[0].hash);
 const pair=await acquireMainnetBuyerPaymentProof({
  order:{marketplace:order.buyer,buyer:vault,paymentTxHash:receiptHash,inboundMessageHash:msg.hash},
  fetcher,historicalFetcher,toncenterApiKey:apiKey,sourceWithAccount:true
 });
 const d=pair.buyerProof,r=pair.marketplaceProof;
 if(d.transactionHash!==msg.txHash||r.transactionHash!==receiptHash||
    typeof d.accountProofBoc!=="string"||typeof d.accountBoc!=="string")
  throw Error("Exact refund dispatch Account proof unavailable");
 const tx=(p)=>getExactTransactionCellFromBlock(p.shardBytes,{
  networkGlobalId:-239,shardBlock:p.shardBlock,account:p.account,
  lt:p.transactionLt,hash:p.transactionHash
 });
 const dispatch=tx(d),receipt=tx(r);
 const incoming=receipt.transaction.inMessage;
 if(!incoming||incoming.info.type!=="internal"||incoming.info.src.toRawString()!==vault)
  throw Error("Invalid buyer refund message");
 const body=incoming.body.beginParse();
 if(body.loadUint(32)!==0x72730506||body.loadUintBig(64)!==BigInt(order.chainOrderId)||
    body.loadUintBig(64)!==operationId||body.loadUintBig(64)!==queryId||
    body.loadCoins()!==200000000n)
  throw Error("Refund body differs from exact Vault operation");
 body.endParse();
 const phase=dispatch.transaction.description;
 if(phase.type!=="generic"||!phase.actionPhase||typeof phase.actionPhase.actionListHash!=="bigint")
  throw Error("Missing committed Mainnet refund action list");
 const actionListBoc=recoverCommittedMainnetRefundAction({
  message:incoming,storedTemplateHash,vault,
  actionListHash:phase.actionPhase.actionListHash.toString(16).padStart(64,"0")
 });
 const receiptBodyHash=incoming.body.hash().toString("hex");
 verifyRefundActionToChainBinding({dispatchTransactionCell:dispatch.transactionCell,
  receiptTransactionCell:receipt.transactionCell,actionListBoc,storedTemplateHash,
  source:vault,buyer:order.buyer,amountNano:"200000000",receiptBodyHash,actualMessageHash:msg.hash});
 const seq=p=>Number(/^\(-1,8000000000000000,(\d+)\)/.exec(p.masterchainBlock)?.[1]);
 const masterchainSeqno=Math.min(seq(d),seq(r));
 if(!Number.isSafeInteger(masterchainSeqno)||masterchainSeqno<policy.minMasterchainSeqno)
  throw Error("Refund predates independently pinned Mainnet Masterchain floor");
 const prepared=prepareIndependentSettlement({networkGlobalId:-239,schemaVersion:2,
  marketplace:config.marketplace,vault,buyer:order.buyer,orderId:order.chainOrderId,
  principal:"200000000",operationId:operationId.toString(),queryId:queryId.toString(),
  epoch:config.epoch,masterchainSeqno,expiresAt:now+900,
  dispatchTemplateHash:storedTemplateHash,dispatchTransactionHash:d.transactionHash,
  dispatchMessageHash:msg.hash,receiptTransactionHash:r.transactionHash,receiptMessageHash:msg.hash});
 const pack=p=>({masterchainBlock:p.masterchainBlock,shardBlock:p.shardBlock,
  transactionLt:p.transactionLt,masterchainBoc:p.masterchainBytes.toString("base64"),
  shardBoc:p.shardBytes.toString("base64")});
 return {schemaVersion:1,networkGlobalId:-239,...prepared,
  dispatch:{...pack(d),accountProofBoc:d.accountProofBoc,accountBoc:d.accountBoc},
  receipt:pack(r),actionListBoc:actionListBoc.toString("base64"),receiptBodyHash};
}


// Read-only order trace reader. Index results are locators only. Reuse raw
// block bytes for the SAME exact block identity, but authenticate every
// transaction/account/shard path independently before exposing its Cell.
export function createMainnetFinalityTraceReader({
 binary,config,fetcher=fetch,historicalFetcher=fetchMainnetHistoricalTransactionSnapshot,
 apiKey=process.env.TONCENTER_MAINNET_API_KEY??process.env.TONCENTER_API_KEY
}={}){
 if(typeof binary!=="string"||typeof config!=="string"||
    typeof fetcher!=="function"||typeof historicalFetcher!=="function")
  throw Error("Pinned Mainnet order finality reader required");
 if(apiKey!==undefined&&(typeof apiKey!=="string"||!/^[A-Za-z0-9._-]{16,512}$/.test(apiKey)))
  throw Error("Invalid Mainnet finality API key");
 const blocks=new Map(),snapshots=new Map(),verified=new Map();
 const anchoredLocators=new WeakMap();
 let lastRead=0;
 async function get(path,params){
  if(!["/api/v3/transactions","/api/v3/transactionsByMessage","/api/v2/lookupBlock"].includes(path))
   throw Error("Unexpected Mainnet finality locator endpoint");
  const url=new URL(path,BASE);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  for(let attempt=0;attempt<3;attempt++){
   if(!apiKey&&lastRead)await sleep(Math.max(0,1200-(Date.now()-lastRead)));
   lastRead=Date.now();
   const res=await fetcher(url.href,{method:"GET",redirect:"error",
    signal:AbortSignal.timeout(20000),headers:{accept:"application/json",
     ...(apiKey?{"X-API-Key":apiKey}:{})}});
   if(res?.ok)return await res.json();
   if(![429,500,502,503,504].includes(res?.status)||attempt===2)
    throw Error("Mainnet finality locator HTTP "+(res?.status??"unknown"));
   await sleep(2000*(attempt+1));
  }
 }
 async function block(workchain,shard,seqno){
  const key=[workchain,shard,seqno].join(":");
  if(!blocks.has(key)){
   const b=await get("/api/v2/lookupBlock",{workchain,
    shard:BigInt.asIntN(64,BigInt("0x"+shard)).toString(),seqno});
   if(b?.ok!==true)throw Error("Mainnet finality block locator unavailable");
   blocks.set(key,blockReference(b.result,workchain,shard,seqno));
  }
  return blocks.get(key);
 }
 async function anchor(row){
  const account=rawAccount(row?.account),transactionHash=hashHex(row?.hash),
   transactionLt=positive(row?.lt);
  if(row?.block_ref?.workchain!==0)throw Error("Mainnet finality shard locator mismatch");
  const seqno=uintSeq(row.mc_block_seqno),shardSeqno=uintSeq(row.block_ref.seqno),
   shard=shardId(row.block_ref.shard);
  const key=JSON.stringify([account,transactionHash,transactionLt,seqno,shard,shardSeqno]);
  if(verified.has(key))return verified.get(key);
  if(verified.size>=48)throw Error("Mainnet finality trace exceeds transaction bound");
  const masterchainBlock=await block(-1,"8000000000000000",seqno);
  const shardBlock=await block(0,shard,shardSeqno);
  const snapshotKey=masterchainBlock+":"+shardBlock;
  if(!snapshots.has(snapshotKey)){
   if(snapshots.size>=16)throw Error("Mainnet finality trace exceeds block bound");
   const data=await historicalFetcher({account,transactionLt,masterchainBlock,shardBlock,withAccount:false});
   if(data?.networkGlobalId!==-239||data.masterchainBlock!==masterchainBlock||
      data.shardBlock!==shardBlock||data.account!==account||data.transactionLt!==transactionLt)
    throw Error("Mainnet finality historical block identity conflict");
   snapshots.set(snapshotKey,{masterchainBytes:Buffer.from(data.masterchainBoc,"base64"),
    shardBytes:Buffer.from(data.shardBoc,"base64")});
  }
  const bytes=snapshots.get(snapshotKey);
  const checked=verifyMainnetAnchoredTransaction({binary,config,masterchainBlock,shardBlock,
   account,transactionHash,transactionLt,...bytes});
  if(checked.exactTransactionIncluded!==true||checked.masterchainProofVerified!==true||
     checked.exactShardDescriptorVerified!==true||checked.networkGlobalId!==-239)
   throw Error("Unverified Mainnet order transaction");
  const {transactionCell,transaction}=getExactTransactionCellFromBlock(bytes.shardBytes,{
   networkGlobalId:-239,shardBlock,account,lt:transactionLt,hash:transactionHash});
  const result=Object.freeze({account,transactionHash,transactionLt,masterchainSeqno:seqno,
   transactionCell,transaction});
  verified.set(key,result);
  anchoredLocators.set(result,{masterchainBlock,shardBlock,account,transactionLt,transactionHash});
  return result;
 }
 function rows(data,max){
  if(!Array.isArray(data?.transactions)||data.transactions.length>max)
   throw Error("Unexpected Mainnet finality transaction page");
  return data.transactions;
 }
 async function byHash(account,hash){
  const list=rows(await get("/api/v3/transactions",{account,hash,limit:2}),2)
   .filter(x=>rawAccount(x.account)===account&&hashHex(x.hash)===hash);
  if(list.length!==1)throw Error("Exact Mainnet finality transaction locator missing");
  return anchor(list[0]);
 }
 async function byMessage(account,hash,direction){
  if(!["in","out"].includes(direction))throw Error("Invalid Mainnet finality message direction");
  const list=rows(await get("/api/v3/transactionsByMessage",{msg_hash:hash,direction,limit:10}),10)
   .filter(x=>rawAccount(x.account)===account&&
    (direction==="out"||hashHex(x.in_msg?.hash)===hash));
  if(list.length!==1)throw Error("Exact Mainnet finality message locator missing or ambiguous");
  return anchor(list[0]);
 }
 async function attestation(vault,verifier,statementHash){
  const list=rows(await get("/api/v3/transactions",{account:vault,limit:20,sort:"desc"}),20)
   .filter(row=>{
    const m=row?.in_msg;
    if(!m||String(m.opcode).toLowerCase()!=="0x72730402"||
       typeof m.source!=="string"||rawAccount(m.source)!==verifier)return false;
    try{
     const s=Cell.fromBase64(m.message_content.body).beginParse();
     return s.loadUint(32)===0x72730402&&s.loadUintBig(256).toString(16).padStart(64,"0")===statementHash;
    }catch{return false;}
   });
  if(list.length!==1)throw Error("Exact Vault attestation callback locator missing or ambiguous");
  return anchor(list[0]);
 }
 async function postState(transaction,expectedCodeHash){
  const locator=anchoredLocators.get(transaction);
  if(!locator||!HASH.test(expectedCodeHash??""))throw Error("Authenticated transaction and pinned contract code required");
  const {account,transactionLt,transactionHash,masterchainBlock,shardBlock}=locator;
  const data=await historicalFetcher({account,transactionLt,masterchainBlock,shardBlock,withAccount:true});
  if(data?.networkGlobalId!==-239||data.account!==account||data.transactionLt!==transactionLt||
     data.masterchainBlock!==masterchainBlock||data.shardBlock!==shardBlock||
     typeof data.accountBoc!=="string"||typeof data.accountProofBoc!=="string"||
     data.accountBoc.length>12*1024*1024||data.accountProofBoc.length>12*1024*1024)
   throw Error("Historical account state locator mismatch");
  const accountBoc=Buffer.from(data.accountBoc,"base64"),cells=Cell.fromBoc(accountBoc);
  if(cells.length!==1||cells[0].isExotic||!Buffer.isBuffer(transaction.transaction.stateUpdate?.newHash)||
     !cells[0].hash(0).equals(transaction.transaction.stateUpdate.newHash))
   throw Error("Historical account does not match authenticated transaction post-state");
  const proof=verifyNativeAccountProof({proof:Buffer.from(data.accountProofBoc,"base64"),accountBoc,
    networkGlobalId:-239,shardBlock,account,expectedAccountHash:cells[0].hash(0).toString("hex"),
    expectedCodeHash,expectedLastTransactionHash:transactionHash,expectedLastTransactionLt:transactionLt});
  if(proof.networkGlobalId!==-239||proof.blockToStateRootVerified!==true||proof.shardStateToAccountDictionaryPathVerified!==true||
     proof.account!==account||proof.accountHash!==cells[0].hash(0).toString("hex"))
   throw Error("Historical account proof not authenticated");
  const s=cells[0].beginParse();if(!s.loadBit())throw Error("Missing historical account");
  const value=loadAccount(s);s.endParse();
  const active=value.storage.state;
  if(value.addr.toRawString()!==account||active.type!=="active"||!active.state.code||!active.state.data||
     active.state.code.hash().toString("hex")!==expectedCodeHash)
   throw Error("Historical contract code or identity mismatch");
  return active.state.data;
 }
 return Object.freeze({byHash,byMessage,attestation,postState});
}
