const CHAIN_IDS: Record<string,number> = {ETH:1,POL:137,BSC:56,Base:8453};
const PUBLIC_RPC:Record<string,string>={ETH:"https://ethereum-rpc.publicnode.com",POL:"https://polygon-bor-rpc.publicnode.com",BSC:"https://bsc-rpc.publicnode.com",Base:"https://base-rpc.publicnode.com"};
const ALCHEMY_HOST:Record<string,string>={ETH:"eth-mainnet",POL:"polygon-mainnet",BSC:"bnb-mainnet",Base:"base-mainnet"};
function endpoints(network:string){
 const key=network.toUpperCase(),alchemy=Deno.env.get("V4_PREMIUM_ALCHEMY_FREE_KEY");
 const a=Deno.env.get("V4_PREMIUM_RPC_"+key)??PUBLIC_RPC[network];
 const b=Deno.env.get("V4_PREMIUM_RPC_"+key+"_SECONDARY")??(alchemy&&ALCHEMY_HOST[network]?"https://"+ALCHEMY_HOST[network]+".g.alchemy.com/v2/"+encodeURIComponent(alchemy):undefined);
 if(!a||!b)throw Error("Independent free RPCs not configured");
 for(const v of [a,b]){const u=new URL(v);if(u.protocol!=="https:"||u.username||u.password||u.hash)throw Error("Invalid RPC URL")}
 if(new URL(a).hostname===new URL(b).hostname)throw Error("Independent RPCs required");
 return [a,b] as const;
}
const TRANSFER="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const HASH=/^0x[0-9a-f]{64}$/i, ADDRESS=/^0x[0-9a-f]{40}$/i;
function integer(x:unknown):bigint {if(typeof x!=="string" || !/^0x[0-9a-f]+$/i.test(x)) throw Error("Invalid RPC quantity");return BigInt(x)}
class RpcFailure extends Error {
 constructor(public readonly code:string,public readonly method?:string){super(method?method+" "+code:code)}
}
async function rpcOnce(url:string,method:string,params:unknown[]) {
 let res:Response;
 try{res=await fetch(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(8000)})}catch(e){throw new RpcFailure(e instanceof Error&&(e.name==="TimeoutError"||e.name==="AbortError")?"timeout":"transport")}
 if(!res.ok) throw new RpcFailure("http_"+res.status);
 let body:any;try{body=await res.json()}catch{throw new RpcFailure("invalid_json")}
 if(body.error)throw new RpcFailure(Number.isSafeInteger(body.error.code)?"rpc_"+body.error.code:"rpc_error");
 if(body.id!==1||body.result==null)throw new RpcFailure("empty_result");
 return body.result;
}
// Base public endpoints are prone to shared-IP burst limits. Serialize requests
// per endpoint within an isolate; a 429 gets one bounded retry, then fails closed.
const baseRpcHosts=new Set(["base-rpc.publicnode.com","base.drpc.org","mainnet.base.org","base.public.blockpi.network","base-mainnet.g.alchemy.com"]);
const baseQueues=new Map<string,Promise<void>>();
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function rpc(url:string,method:string,params:unknown[]) {
 const host=new URL(url).hostname;
 if(!baseRpcHosts.has(host)){try{return await rpcOnce(url,method,params)}catch(e){if(e instanceof RpcFailure)throw new RpcFailure(e.code,method);throw e}}
 const previous=baseQueues.get(host)??Promise.resolve();
 const task=previous.then(async()=>{
  try{return await rpcOnce(url,method,params)}catch(e){
   if(!(e instanceof RpcFailure)||e.code!=="http_429")throw e;
   await delay(2500);
   return rpcOnce(url,method,params);
  }
 });
 const tail=task.then(()=>delay(400),()=>delay(400));
 baseQueues.set(host,tail);
 try{return await task}finally{void tail.then(()=>{if(baseQueues.get(host)===tail)baseQueues.delete(host)})}
}
type Invoice={network:string;receiver:string;token_identifier:string;amount_micros:string|number;created_at:string;expires_at:string};
export function premiumSafeDepth(block:bigint,safe:bigint,latest:bigint,minimum:number){
 return Number.isInteger(minimum)&&minimum>=6&&minimum<=64&&block>0n&&safe>=block&&latest>=safe&&latest-block+1n>=BigInt(minimum);
}
// Only the explicitly bound Ethereum USDT contract has this narrow metadata fallback.
 // Transfer receipt, raw amount, canonical block and finality are still checked by both RPCs.
const ETH_USDT="0xdac17f958d2ee523a2206206994597c13d831ec7";
async function historicalDecimals(url:string,i:Invoice,block:string,allowPrimary403:boolean){
 const fixed=i.network==="ETH"&&i.token_identifier.toLowerCase()===ETH_USDT;
 let result:unknown;
 try{result=await rpc(url,"eth_call",[{to:i.token_identifier,data:"0x313ce567"},block])}
 catch(cause){
  if(!fixed||!allowPrimary403||!(cause instanceof RpcFailure)||cause.code!=="http_403"||cause.method!=="eth_call")throw cause;
  console.warn("Premium ETH USDT primary historical decimals forbidden; fixed six decimals, secondary historical metadata still required");
  return 6n;
 }
 const d=integer(result);
 if(fixed&&d!==6n)throw Error("Unexpected ETH USDT decimals");
 return d;
}
async function inspect(url:string,i:Invoice,hash:string,minimum=0,allowPrimary403=false){
 const chain=CHAIN_IDS[i.network];if(!chain || !ADDRESS.test(i.receiver) || !ADDRESS.test(i.token_identifier))throw Error("Unsupported route");
 const [cid,receipt,finalized]=await Promise.all([rpc(url,"eth_chainId",[]),rpc(url,"eth_getTransactionReceipt",[hash]),rpc(url,"eth_getBlockByNumber",[minimum?"safe":"finalized",false])]);
 if(integer(cid)!==BigInt(chain)||receipt.transactionHash?.toLowerCase()!==hash||integer(receipt.status)!==1n||!HASH.test(receipt.blockHash)||integer(receipt.blockNumber)>integer(finalized.number))throw Error(minimum?"Not safe":"Not finalized");
 if(minimum){
  if(i.network!=="ETH")throw Error("Fast route unsupported");
  const latest=await rpc(url,"eth_getBlockByNumber",["latest",false]);
  if(!premiumSafeDepth(integer(receipt.blockNumber),integer(finalized.number),integer(latest.number),minimum))throw Error("Insufficient safe depth");
 }
 const [block,decimal]=await Promise.all([rpc(url,"eth_getBlockByNumber",[receipt.blockNumber,false]),historicalDecimals(url,i,receipt.blockNumber,allowPrimary403)]);
 if(block.hash?.toLowerCase()!==receipt.blockHash.toLowerCase()||integer(block.number)!==integer(receipt.blockNumber))throw Error("Not canonical");
 const timestamp=Number(integer(block.timestamp))*1000;
 if(!Number.isSafeInteger(timestamp)||timestamp<Date.parse(i.created_at)||timestamp>Date.parse(i.expires_at))throw Error("Transfer outside invoice window");
 const decimals=decimal;if(decimals<6n||decimals>18n)throw Error("Unsupported token decimals");
 if(!/^\d+$/.test(String(i.amount_micros))||!Number.isSafeInteger(Number(i.amount_micros)))throw Error("Invalid invoice amount");
 const amount=BigInt(i.amount_micros)*10n**(decimals-6n);
 const target="0x"+"0".repeat(24)+i.receiver.slice(2).toLowerCase();
 const logs=Array.isArray(receipt.logs)?receipt.logs.filter((l:any)=>l.removed!==true&&l.address?.toLowerCase()===i.token_identifier.toLowerCase()&&l.transactionHash?.toLowerCase()===hash&&l.blockHash?.toLowerCase()===receipt.blockHash.toLowerCase()&&l.topics?.length===3&&l.topics[0]?.toLowerCase()===TRANSFER&&l.topics[2]?.toLowerCase()===target&&/^0x0{24}[0-9a-f]{40}$/i.test(l.topics[1])&&HASH.test(l.data)&&integer(l.data)===amount):[];
 if(logs.length!==1)throw Error("No unique matching transfer");
 const log=logs[0];
 const sender="0x"+log.topics[1].slice(-40).toLowerCase();
 if(sender==="0x"+"0".repeat(40)||sender===i.receiver.toLowerCase())throw Error("Invalid sender");
 return {proof:{eventId:hash+":"+integer(log.logIndex).toString(),txHash:hash,blockHash:receipt.blockHash.toLowerCase(),sender,chainTimestamp:new Date(timestamp).toISOString(),amountMicros:String(i.amount_micros),token:i.token_identifier.toLowerCase(),receiver:i.receiver.toLowerCase(),network:i.network},blockNumber:integer(receipt.blockNumber).toString()};
}
export async function verifyEvmInvoice(i:Invoice,hash:string) {
 if(!HASH.test(hash)||!CHAIN_IDS[i.network])throw Error("Unsupported transaction");
 const [a,b]=endpoints(i.network);
 const [x,y]=await Promise.all([inspect(a,i,hash.toLowerCase(),0,true),inspect(b,i,hash.toLowerCase())]);
 if(JSON.stringify(x)!==JSON.stringify(y))throw Error("RPC evidence mismatch");
 return x.proof;
}
export async function verifyEvmFastInvoice(i:Invoice,hash:string,minimum:number){
 if(i.network!=="ETH"||!HASH.test(hash)||!Number.isInteger(minimum)||minimum<6||minimum>64)throw Error("Invalid fast proof request");
 const [a,b]=endpoints(i.network);
 const [x,y]=await Promise.all([inspect(a,i,hash.toLowerCase(),minimum,true),inspect(b,i,hash.toLowerCase(),minimum)]);
 if(JSON.stringify(x)!==JSON.stringify(y))throw Error("Fast RPC evidence mismatch");
 return x;
}
export async function reviewEvmFastReceipt(i:Invoice,receipt:{event_id:string;block_number:string;block_hash:string;confirmations:number;evidence:Record<string,unknown>}){
 if(i.network!=="ETH"||!/^\d+$/.test(receipt.block_number)||!HASH.test(receipt.block_hash))throw Error("Invalid fast receipt");
 const n=BigInt(receipt.block_number),hex="0x"+n.toString(16),hash=receipt.event_id.split(":")[0];
 const observations=await Promise.all(endpoints("ETH").map(async url=>{
  const [chain,safe,final,block]=await Promise.all([rpc(url,"eth_chainId",[]),rpc(url,"eth_getBlockByNumber",["safe",false]),rpc(url,"eth_getBlockByNumber",["finalized",false]),rpc(url,"eth_getBlockByNumber",[hex,false])]);
  if(integer(chain)!==1n||integer(safe.number)<n||integer(safe.number)<integer(final.number)||integer(block.number)!==n||!HASH.test(block.hash))throw Error("Fast canonical review unavailable");
  return {hash:block.hash.toLowerCase(),final:integer(final.number)>=n};
 }));
 if(observations[0].hash!==observations[1].hash)throw Error("Canonical providers disagree");
 if(observations[0].hash!==receipt.block_hash)return {state:"reorg" as const,canonicalHash:observations[0].hash};
 const final=observations.every(x=>x.final);
 const proof=final?await verifyEvmInvoice(i,hash):(await verifyEvmFastInvoice(i,hash,receipt.confirmations)).proof;
 if(Object.keys(proof).length!==Object.keys(receipt.evidence).length||Object.entries(proof).some(([k,v])=>receipt.evidence[k]!==v))throw Error("Fast receipt evidence changed");
 return {state:final?"finalized" as const:"pending" as const,canonicalHash:observations[0].hash};
}

// A cursor advances only across finalized blocks successfully queried with no candidate.
// One invocation scans at most four chunks. Candidates are still verified independently.
export async function discoverEvmInvoice(i:Invoice,cursor:string|null=null,headTag:"finalized"|"safe"="finalized"):Promise<{hashes:string[];nextBlock:string|null;complete:boolean}> {
 if(headTag==="safe"&&i.network!=="ETH")throw Error("Fast route unsupported");
 const [url]=endpoints(i.network);
 if(!CHAIN_IDS[i.network]||!ADDRESS.test(i.receiver)||!ADDRESS.test(i.token_identifier))throw Error("Discovery unavailable");
 if(integer(await rpc(url,"eth_chainId",[]))!==BigInt(CHAIN_IDS[i.network]))throw Error("Wrong chain");
 const final=await rpc(url,"eth_getBlockByNumber",[headTag,false]),head=integer(final.number);
 const start=Math.ceil(Date.parse(i.created_at)/1000),end=Math.floor(Date.parse(i.expires_at)/1000);
 const finalTime=Number(integer(final.timestamp));
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||!Number.isSafeInteger(finalTime))throw Error("Invalid invoice window");
 if(finalTime<start)return {hashes:[],nextBlock:cursor,complete:false};
 const timestamps=new Map<bigint,number>([[head,finalTime]]);
 const stamp=async(n:bigint)=>{
  const known=timestamps.get(n);if(known!==undefined)return known;
  const block=await rpc(url,"eth_getBlockByNumber",["0x"+n.toString(16),false]);
  const value=Number(integer(block.timestamp));
  if(integer(block.number)!==n||!Number.isSafeInteger(value)||value<0)throw Error("Invalid discovery block");
  timestamps.set(n,value);return value;
 };
 async function lowerBound(t:number,lo:bigint,hi:bigint) {
  while(lo<hi){const mid=(lo+hi)/2n;if(await stamp(mid)<t)lo=mid+1n;else hi=mid}
  return lo;
 }
 if(cursor!==null&&!/^\d+$/.test(cursor))throw Error("Invalid cursor");
 // Start near the head; expand backwards only until a verified earlier timestamp.
 // This avoids historical RPC calls millions of blocks away for a recent invoice.
 let first:bigint;
 if(cursor!==null)first=BigInt(cursor);
 else{
  let step=256n,lo=head>step?head-step:0n;
  while(lo>0n&&await stamp(lo)>=start){step*=2n;lo=head>step?head-step:0n}
  first=await lowerBound(start,lo,head+1n);
 }
 if(first>head)return {hashes:[],nextBlock:first.toString(),complete:finalTime>end&&first===head+1n};
 const boundedLast=first+1999n<head?first+1999n:head;
 const boundedTime=boundedLast===head?finalTime:await stamp(boundedLast);
 const complete=boundedTime>end;
 const last=complete?(await lowerBound(end+1,first,boundedLast+1n))-1n:boundedLast;
 const target="0x"+"0".repeat(24)+i.receiver.slice(2).toLowerCase();
 const hashes=new Set<string>();
 for(let from=first;from<=last;from+=500n){
  const to=from+499n<last?from+499n:last;
  const logs=await rpc(url,"eth_getLogs",[{fromBlock:"0x"+from.toString(16),toBlock:"0x"+to.toString(16),address:i.token_identifier,topics:[TRANSFER,null,target]}]);
  if(!Array.isArray(logs)||logs.length>=1000)throw Error("Incomplete discovery response");
  for(const l of logs){
   if(l.removed!==true&&HASH.test(l.transactionHash)&&HASH.test(l.data)){
    const value=integer(l.data),micros=BigInt(i.amount_micros);
    if(Array.from({length:13},(_,k)=>micros*10n**BigInt(k)).includes(value))hashes.add(l.transactionHash.toLowerCase());
   }
  }
 }
 if(hashes.size>20)throw Error("Ambiguous discovery; manual review required");
 return {hashes:[...hashes],nextBlock:(last+1n).toString(),complete};
}

/** Read-only provider acceptance. No invoice, database mutation or transaction submission. */
// Fixed public alternatives are probe-only. No caller-provided URL, no automatic switch.
const PROBE_ALTERNATIVES:Record<string,string>={BSC:"https://rpc-bsc.48.club",Base:"https://mainnet.base.org"};
const BASE_PROBE_ALTERNATIVES:Record<string,string>={primary_blockpi:"https://base.public.blockpi.network/v1/rpc/public",primary_alchemy_public:"https://base-mainnet.g.alchemy.com/public"};
export async function probeEvmRoute(network:string,receiver:string,token:string,decimals:number,pair="configured"){
 let stage="configuration";
 const diagnostics:{provider:string;check:string;ok:boolean;reason?:string;ageSeconds?:number}[]=[];
 try{
  const configured=endpoints(network);
  const baseAlternate=network==="Base"?BASE_PROBE_ALTERNATIVES[pair]:undefined;
  const alternate=baseAlternate??PROBE_ALTERNATIVES[network];
  if(pair!=="configured"&&(!alternate||(!baseAlternate&&!["primary_alternative","secondary_alternative"].includes(pair))))throw Error("Unsupported probe pair");
  const urls=pair==="configured"?configured:[configured[pair==="secondary_alternative"?1:0],alternate] as const;
  if(new URL(urls[0]).hostname===new URL(urls[1]).hostname)throw Error("Independent providers required");
  const labels=pair==="configured"?["primary","secondary"]:[pair==="secondary_alternative"?"secondary":"primary","alternative"];
  const check=async<T>(idx:number,name:string,run:()=>Promise<T>):Promise<T>=>{
   try{const result=await run();diagnostics.push({provider:labels[idx],check:name,ok:true});return result}
   catch(e){diagnostics.push({provider:labels[idx],check:name,ok:false,reason:e instanceof RpcFailure?e.code:"invalid_result"});throw e}
  };
  if(!ADDRESS.test(token)||!ADDRESS.test(receiver))throw Error("Invalid route");
  stage="chain_and_finalized";
  const checks=await Promise.allSettled(urls.map(async (u,idx)=>{
   const chain=await check(idx,"chain_id",async()=>{const v=await rpc(u,"eth_chainId",[]);if(integer(v)!==BigInt(CHAIN_IDS[network]))throw new RpcFailure("wrong_chain");return v});
   void chain;
   const head=await check(idx,"finalized",async()=>{
    const h=await rpc(u,"eth_getBlockByNumber",["finalized",false]);
    if(!HASH.test(h.hash)||integer(h.number)<=0n)throw new RpcFailure("invalid_finalized_head");
    const age=Math.floor(Date.now()/1000-Number(integer(h.timestamp)));
    diagnostics.push({provider:labels[idx],check:"finalized_age",ok:age>=-60&&age<=7200,ageSeconds:age});
    if(age< -60||age>7200)throw new RpcFailure("stale_finalized");
    return h;
   });
   return integer(head.number);
  }));
  if(checks.some(c=>c.status==="rejected"))return {ok:false,network,token,stage,pair,diagnostics,receiptVerified:false};
  const heads=checks.map(c=>(c as PromiseFulfilledResult<bigint>).value);
  const n=heads[0]<heads[1]?heads[0]:heads[1],tag="0x"+n.toString(16);
  stage="canonical_block_token_and_logs";
  const target="0x"+"0".repeat(24)+receiver.slice(2).toLowerCase();
  const results=await Promise.allSettled(urls.map(async (u,idx)=>check(idx,"canonical_block_token_and_logs",async()=>{
   const [block,code,d,logs,balance]=await Promise.all([
    rpc(u,"eth_getBlockByNumber",[tag,false]),rpc(u,"eth_getCode",[token,tag]),
    rpc(u,"eth_call",[{to:token,data:"0x313ce567"},tag]),
    rpc(u,"eth_getLogs",[{fromBlock:tag,toBlock:tag,address:token,topics:[TRANSFER,null,target]}]),
    rpc(u,"eth_call",[{to:token,data:"0x70a08231"+target.slice(2)},tag])
   ]);
   if(!HASH.test(block.hash)||integer(block.number)!==n||typeof code!=="string"||!/^0x[0-9a-f]{2,}$/i.test(code)||integer(d)!==BigInt(decimals)||!Array.isArray(logs)||!/^0x[0-9a-f]{64}$/i.test(balance))throw Error("Incompatible token interface");
   return {blockHash:block.hash.toLowerCase(),code:code.toLowerCase(),decimals:Number(integer(d)),balance:integer(balance).toString(),logs:logs.map((l:any)=>{if(!HASH.test(l.transactionHash)||!HASH.test(l.blockHash)||l.blockHash.toLowerCase()!==block.hash.toLowerCase())throw Error("Invalid log");return l.transactionHash.toLowerCase()+":"+integer(l.logIndex).toString()}).sort()};
  })));
  if(results.some(r=>r.status==="rejected"))return {ok:false,network,token,stage,pair,diagnostics,receiptVerified:false};
  const values=results.map(r=>(r as PromiseFulfilledResult<unknown>).value);
  if(JSON.stringify(values[0])!==JSON.stringify(values[1]))throw new RpcFailure("provider_disagreement");
  return {ok:true,network,token,decimals,finalizedBlock:n.toString(),pair,diagnostics,receiptVerified:false};
 }catch(e){return {ok:false,network,token,stage,pair,diagnostics,reason:e instanceof RpcFailure?e.code:"invalid_result",receiptVerified:false}}
}
