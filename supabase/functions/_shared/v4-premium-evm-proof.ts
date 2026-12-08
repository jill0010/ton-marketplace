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
async function rpc(url:string,method:string,params:unknown[]) {
 const res=await fetch(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(8000)});
 if(!res.ok) throw Error("RPC unavailable");
 const body=await res.json();if(body.error || body.id!==1 || body.result==null)throw Error("RPC result unavailable");return body.result;
}
type Invoice={network:string;receiver:string;token_identifier:string;amount_micros:string|number;created_at:string;expires_at:string};
async function inspect(url:string,i:Invoice,hash:string){
 const chain=CHAIN_IDS[i.network];if(!chain || !ADDRESS.test(i.receiver) || !ADDRESS.test(i.token_identifier))throw Error("Unsupported route");
 const [cid,receipt,finalized]=await Promise.all([rpc(url,"eth_chainId",[]),rpc(url,"eth_getTransactionReceipt",[hash]),rpc(url,"eth_getBlockByNumber",["finalized",false])]);
 if(integer(cid)!==BigInt(chain)||receipt.transactionHash?.toLowerCase()!==hash||integer(receipt.status)!==1n||!HASH.test(receipt.blockHash)||integer(receipt.blockNumber)>integer(finalized.number))throw Error("Not finalized");
 const [block,decimal]=await Promise.all([rpc(url,"eth_getBlockByNumber",[receipt.blockNumber,false]),rpc(url,"eth_call",[{to:i.token_identifier,data:"0x313ce567"},receipt.blockNumber])]);
 if(block.hash?.toLowerCase()!==receipt.blockHash.toLowerCase()||integer(block.number)!==integer(receipt.blockNumber))throw Error("Not canonical");
 const timestamp=Number(integer(block.timestamp))*1000;
 if(!Number.isSafeInteger(timestamp)||timestamp<Date.parse(i.created_at)||timestamp>Date.parse(i.expires_at))throw Error("Transfer outside invoice window");
 const decimals=integer(decimal);if(decimals<6n||decimals>18n)throw Error("Unsupported token decimals");
 if(!/^\d+$/.test(String(i.amount_micros))||!Number.isSafeInteger(Number(i.amount_micros)))throw Error("Invalid invoice amount");
 const amount=BigInt(i.amount_micros)*10n**(decimals-6n);
 const target="0x"+"0".repeat(24)+i.receiver.slice(2).toLowerCase();
 const logs=Array.isArray(receipt.logs)?receipt.logs.filter((l:any)=>l.removed!==true&&l.address?.toLowerCase()===i.token_identifier.toLowerCase()&&l.transactionHash?.toLowerCase()===hash&&l.blockHash?.toLowerCase()===receipt.blockHash.toLowerCase()&&l.topics?.length===3&&l.topics[0]?.toLowerCase()===TRANSFER&&l.topics[2]?.toLowerCase()===target&&/^0x0{24}[0-9a-f]{40}$/i.test(l.topics[1])&&HASH.test(l.data)&&integer(l.data)===amount):[];
 if(logs.length!==1)throw Error("No unique matching transfer");
 const log=logs[0];
 const sender="0x"+log.topics[1].slice(-40).toLowerCase();
 if(sender==="0x"+"0".repeat(40)||sender===i.receiver.toLowerCase())throw Error("Invalid sender");
 return {eventId:hash+":"+integer(log.logIndex).toString(),txHash:hash,blockHash:receipt.blockHash.toLowerCase(),sender,chainTimestamp:new Date(timestamp).toISOString(),amountMicros:String(i.amount_micros),token:i.token_identifier.toLowerCase(),receiver:i.receiver.toLowerCase(),network:i.network};
}
export async function verifyEvmInvoice(i:Invoice,hash:string) {
 if(!HASH.test(hash)||!CHAIN_IDS[i.network])throw Error("Unsupported transaction");
 const [a,b]=endpoints(i.network);
 const [x,y]=await Promise.all([inspect(a,i,hash.toLowerCase()),inspect(b,i,hash.toLowerCase())]);
 if(JSON.stringify(x)!==JSON.stringify(y))throw Error("RPC evidence mismatch");
 return x;
}

// A cursor advances only across finalized blocks successfully queried with no candidate.
// One invocation scans at most four chunks. Candidates are still verified independently.
export async function discoverEvmInvoice(i:Invoice,cursor:string|null=null):Promise<{hashes:string[];nextBlock:string|null;complete:boolean}> {
 const [url]=endpoints(i.network);
 if(!CHAIN_IDS[i.network]||!ADDRESS.test(i.receiver)||!ADDRESS.test(i.token_identifier))throw Error("Discovery unavailable");
 if(integer(await rpc(url,"eth_chainId",[]))!==BigInt(CHAIN_IDS[i.network]))throw Error("Wrong chain");
 const final=await rpc(url,"eth_getBlockByNumber",["finalized",false]),head=integer(final.number);
 const start=Math.ceil(Date.parse(i.created_at)/1000),end=Math.floor(Date.parse(i.expires_at)/1000);
 const finalTime=Number(integer(final.timestamp));
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||!Number.isSafeInteger(finalTime))throw Error("Invalid invoice window");
 if(finalTime<start)return {hashes:[],nextBlock:cursor,complete:false};
 const stamp=async(n:bigint)=>Number(integer((await rpc(url,"eth_getBlockByNumber",["0x"+n.toString(16),false])).timestamp));
 async function lowerBound(t:number,lo:bigint,hi:bigint) {
  while(lo<hi){const mid=(lo+hi)/2n;if(await stamp(mid)<t)lo=mid+1n;else hi=mid}
  return lo;
 }
 if(cursor!==null&&!/^\d+$/.test(cursor))throw Error("Invalid cursor");
 const first=cursor===null?await lowerBound(start,0n,head+1n):BigInt(cursor);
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
export async function probeEvmRoute(network:string,receiver:string,token:string,decimals:number){
 let stage="configuration";
 try{
  const urls=endpoints(network);
  if(!ADDRESS.test(token)||!ADDRESS.test(receiver))throw Error("Invalid route");
  stage="chain_and_finalized";
  const heads=await Promise.all(urls.map(async u=>{
   const [chain,head]=await Promise.all([rpc(u,"eth_chainId",[]),rpc(u,"eth_getBlockByNumber",["finalized",false])]);
   if(integer(chain)!==BigInt(CHAIN_IDS[network])||!HASH.test(head.hash)||integer(head.number)<=0n)throw Error("Invalid finalized head");
   const age=Date.now()/1000-Number(integer(head.timestamp));
   if(age< -60||age>7200)throw Error("Stale finalized head");
   return integer(head.number);
  }));
  const n=heads[0]<heads[1]?heads[0]:heads[1],tag="0x"+n.toString(16);
  stage="canonical_block_token_and_logs";
  const target="0x"+"0".repeat(24)+receiver.slice(2).toLowerCase();
  const results=await Promise.all(urls.map(async u=>{
   const [block,code,d,logs,balance]=await Promise.all([
    rpc(u,"eth_getBlockByNumber",[tag,false]),rpc(u,"eth_getCode",[token,tag]),
    rpc(u,"eth_call",[{to:token,data:"0x313ce567"},tag]),
    rpc(u,"eth_getLogs",[{fromBlock:tag,toBlock:tag,address:token,topics:[TRANSFER,null,target]}]),
    rpc(u,"eth_call",[{to:token,data:"0x70a08231"+target.slice(2)},tag])
   ]);
   if(!HASH.test(block.hash)||integer(block.number)!==n||typeof code!=="string"||!/^0x[0-9a-f]{2,}$/i.test(code)||integer(d)!==BigInt(decimals)||!Array.isArray(logs)||!/^0x[0-9a-f]{64}$/i.test(balance))throw Error("Incompatible token interface");
   return {blockHash:block.hash.toLowerCase(),code:code.toLowerCase(),decimals:Number(integer(d)),balance:integer(balance).toString(),logs:logs.map((l:any)=>{if(!HASH.test(l.transactionHash)||!HASH.test(l.blockHash)||l.blockHash.toLowerCase()!==block.hash.toLowerCase())throw Error("Invalid log");return l.transactionHash.toLowerCase()+":"+integer(l.logIndex).toString()}).sort()};
  }));
  if(JSON.stringify(results[0])!==JSON.stringify(results[1]))throw Error("Provider disagreement");
  return {ok:true,network,token,decimals,finalizedBlock:n.toString(),receiptVerified:false};
 }catch{return {ok:false,network,token,stage,receiptVerified:false}}
}
