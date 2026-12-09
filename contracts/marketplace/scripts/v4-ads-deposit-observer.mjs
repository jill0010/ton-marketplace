// Indexed rows locate candidates only. Reuse the authenticated mainnet
// finality reader and original transaction cells; never sign or broadcast.
import {Address,Cell,beginCell,loadMessage} from "@ton/core";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {createMainnetFinalityTraceReader} from "./v3-mainnet-payment-proof-acquire.mjs";
const RAW=/^0:[0-9a-f]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,HASH=/^[0-9a-f]{64}$/;
const cellHash=c=>c.hash().toString("hex");
const raw=a=>Address.parse(a).toRawString().toLowerCase();
function orderData(o){
 if(!UUID.test(o.id)||!RAW.test(o.wallet_raw)||!RAW.test(o.treasury_raw)||o.wallet_raw===o.treasury_raw||typeof o.amount_nano!=="string"||!(/^[1-9][0-9]{0,15}$/).test(o.amount_nano))throw Error("Invalid deposit identity");
 const amount=BigInt(o.amount_nano),start=Math.floor(Date.parse(o.created_at)/1000),end=Math.floor(Date.parse(o.expires_at)/1000);
 if(amount<100000000n||amount>1000000000000000n||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start||end-start>601)throw Error("Invalid deposit window");
 const expected=cellHash(beginCell().storeUint(0,32).storeStringTail("v4-ads-deposit:"+o.id).endCell());
 return {amount,start,end,expected};
}
function hex(v){if(typeof v!=="string")throw Error("Missing hash");if(HASH.test(v))return v;const b=Buffer.from(v,"base64");if(b.length!==32||b.toString("base64")!==v)throw Error("Invalid hash");return b.toString("hex")}
export function adsDepositMessageMatches(cell,o){
 try{const d=orderData(o),m=loadMessage(cell.beginParse());return m.info.type==="internal"&&m.info.bounced===false&&m.info.src.toRawString()===o.wallet_raw&&m.info.dest.toRawString()===o.treasury_raw&&m.info.value.coins===d.amount&&cellHash(m.body)===d.expected;}catch{return false}
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const transientHttp=status=>[429,500,502,503,504].includes(status);
// Share request pacing across the entire deposit batch, including receipt lookups.
function pacedIndexFetch(fetcher){
 let lastRead=0;
 return async(url,options)=>{
  if(new URL(url).hostname==="toncenter.com"){
   if(lastRead)await sleep(Math.max(0,1500-(Date.now()-lastRead)));
   lastRead=Date.now();
  }
  return fetcher(url,options);
 };
}
// Do not emit remote bodies, tokens, subprocess arguments, or arbitrary error text.
function safeObserverError(e){
 const message=e instanceof Error?e.message:"";
 if(/^(?:Ads locator|Ads finality gateway|Mainnet finality locator) HTTP [1-5][0-9]{2}$/.test(message))return message;
 if(/^Mainnet LiteServer transport unavailable \(HTTP [1-5][0-9]{2}\)$/.test(message))return message;
 if(["Invalid locator response","Deposit scan bound exceeded","Ambiguous deposit receipts","Invalid Ads gateway response","Deposit proof identity mismatch","Wrong authenticated deposit receipt","Wrong authenticated payer receipt","Deposit outside intent window","Exact Mainnet finality transaction locator missing","Exact Mainnet finality message locator missing or ambiguous","Mainnet historical LiteServer block identity mismatch","Mainnet historical block BOC hashes mismatch","Mainnet shard block not bound to authenticated Masterchain","Mainnet transaction not present in anchored shard block","Untrusted Mainnet Lite Client executable","Unverified Mainnet order transaction"].includes(message))return message;
 if(["ETIMEDOUT","EACCES","ENOENT","ECONNRESET","ENETUNREACH","EHOSTUNREACH","ERR_CHILD_PROCESS_STDIO_MAXBUFFER"].includes(e?.code))return e.code;
 if(e?.name==="TimeoutError"||e?.name==="AbortError")return e.name;
 return "Unclassified verification error";
}
export async function locateAdsDeposit(o,{fetcher=fetch,apiKey=process.env.TONCENTER_MAINNET_API_KEY??process.env.TONCENTER_API_KEY,wait=sleep}={}){
 const d=orderData(o),found=new Set();
 for(let page=0;page<4;page++){
  const url=new URL("https://toncenter.com/api/v3/transactions");
  for(const [k,v] of Object.entries({account:o.treasury_raw,start_utime:d.start,end_utime:d.end,sort:"asc",limit:100,offset:page*100}))url.searchParams.set(k,String(v));
  let r;
  for(let attempt=0;attempt<3;attempt++){
   r=await fetcher(url.href,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json",...(apiKey?{"X-API-Key":apiKey}:{})}});
   if(r.ok)break;
   if(!transientHttp(r.status)||attempt===2)throw Error("Ads locator HTTP "+(Number.isInteger(r.status)?r.status:503));
   await wait(2000*(attempt+1));
  }
  const body=await r.json();if(!Array.isArray(body.transactions)||body.transactions.length>100)throw Error("Invalid locator response");
  for(const tx of body.transactions){const m=tx.in_msg;if(!m||m.bounced===true||String(m.value)!==o.amount_nano)continue;
   try{if(raw(tx.account)===o.treasury_raw&&raw(m.source)===o.wallet_raw&&raw(m.destination)===o.treasury_raw&&cellHash(Cell.fromBase64(m.message_content.body))===d.expected)found.add(hex(tx.hash));}catch{/* untrusted locator */}
  }
  if(body.transactions.length<100)break;if(page===3)throw Error("Deposit scan bound exceeded");
 }
 if(found.size>1)throw Error("Ambiguous deposit receipts");
 return [...found][0]??null;
}
function successful(t,requireAction){const p=t.transaction.description;return p?.type==="generic"&&p.aborted===false&&p.computePhase?.type==="vm"&&p.computePhase.success===true&&(p.actionPhase?p.actionPhase.success===true&&p.actionPhase.resultCode===0:!requireAction)}
export async function verifyAdsDeposit({order:o,transactionHash,binary,config,fetcher=fetch}){
 const d=orderData(o);if(!HASH.test(transactionHash))throw Error("Invalid locator");
 const reader=createMainnetFinalityTraceReader({binary,config,fetcher});
 const received=await reader.byHash(o.treasury_raw,transactionHash),inbound=messages(received.transactionCell).inbound;
 if(!successful(received,false)||!inbound||!adsDepositMessageMatches(inbound,o))throw Error("Wrong authenticated deposit receipt");
 const buyer=await reader.byMessage(o.wallet_raw,cellHash(inbound),"out");
 if(!successful(buyer,true)||buyer.transactionHash===received.transactionHash||messages(buyer.transactionCell).outbound.filter(c=>cellHash(c)===cellHash(inbound)&&adsDepositMessageMatches(c,o)).length!==1)throw Error("Wrong authenticated payer receipt");
 const paid=received.transaction.now;if(!Number.isSafeInteger(paid)||paid<d.start||paid>d.end)throw Error("Deposit outside intent window");
 return {action:"finalize",id:o.id,wallet_raw:o.wallet_raw,treasury_raw:o.treasury_raw,amount_nano:o.amount_nano,tx_hash:received.transactionHash,message_hash:cellHash(inbound),buyer_tx_hash:buyer.transactionHash,masterchain_seqno:received.masterchainSeqno,paid_at:paid};
}
export async function runAdsDepositObserverOnce({token,anonKey,binary,config,after=null,fetcher=fetch,locate=locateAdsDeposit,verify=verifyAdsDeposit,onError=()=>{}}={}){
 if(typeof token!=="string"||token.length<48||token.length>256||typeof anonKey!=="string"||anonKey.length<20||typeof binary!=="string"||typeof config!=="string"||(after!==null&&!UUID.test(after)))throw Error("Ads observer not configured");
 async function request(body){const r=await fetcher("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-ads-finality",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{"content-type":"application/json",apikey:anonKey,authorization:"Bearer "+anonKey,"x-v4-ads-proof-token":token},body:JSON.stringify(body)});if(!r.ok)throw Error("Ads finality gateway HTTP "+(Number.isInteger(r.status)?r.status:503));const d=await r.json();if(d?.success!==true||d.mayBroadcast!==false)throw Error("Invalid Ads gateway response");return d;}
 const {orders}=await request({action:"pending",after});if(!Array.isArray(orders)||orders.length>5)throw Error("Invalid pending deposit batch");
 const indexFetcher=pacedIndexFetch(fetcher);
 let previous=after,finalized=0,deferred=0,errors=0;
 for(const o of orders){orderData(o);if(previous!==null&&o.id<=previous)throw Error("Invalid deposit cursor");previous=o.id;
  let phase="locate";
  try{const hash=await locate(o,{fetcher:indexFetcher});if(!hash){deferred++;continue}
   phase="verify";
   const claim=await verify({order:o,transactionHash:hash,binary,config,fetcher:indexFetcher});
   if(claim?.action!=="finalize"||claim.id!==o.id||claim.tx_hash!==hash||claim.wallet_raw!==o.wallet_raw||claim.treasury_raw!==o.treasury_raw||claim.amount_nano!==o.amount_nano)throw Error("Deposit proof identity mismatch");
   phase="finalize";await request(claim);finalized++;
  }catch(e){deferred++;errors++;onError({orderId:o.id,phase,reason:safeObserverError(e)});}
 }
 if(errors===0)await request({action:"heartbeat"});
 return {scanned:orders.length,finalized,deferred,errors,nextAfter:orders.length===5?previous:null,maySign:false,mayBroadcast:false};
}
