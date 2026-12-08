// TRON SolidityNode receipts; see https://developers.tron.network/reference/gettransactioninfobyid-1
const USDT="TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRANSFER="ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const HASH=/^[0-9a-f]{64}$/i;
const ABC="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function addressHex(address:string){
 if(!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address))throw Error("Invalid TRON address");
 let n=0n;for(const ch of address)n=n*58n+BigInt(ABC.indexOf(ch));
 const encoded=n.toString(16).padStart(50,"0");
 if(encoded.length!==50||!encoded.startsWith("41"))throw Error("Invalid TRON payload");
 const bytes=Uint8Array.from(encoded.match(/../g)!,x=>parseInt(x,16));
 const digest=await crypto.subtle.digest("SHA-256",bytes.slice(0,21));
 const checksum=new Uint8Array(await crypto.subtle.digest("SHA-256",digest));
 if(hex(checksum.slice(0,4))!==hex(bytes.slice(21)))throw Error("Invalid TRON checksum");
 return encoded.slice(2,42);
}
type Invoice={network:string;currency:string;receiver:string;token_identifier:string;amount_micros:string|number;created_at:string;expires_at:string};
export function tronProviders(){
 const a=Deno.env.get("V4_PREMIUM_TRON_RPC")??"https://tron-solidity-rpc.publicnode.com",b=Deno.env.get("V4_PREMIUM_TRON_RPC_SECONDARY")??"https://api.trongrid.io",genesis=Deno.env.get("V4_PREMIUM_TRON_GENESIS_ID")?.toLowerCase();
 if(!a||!b||!genesis||!HASH.test(genesis)||new URL(a).protocol!=="https:"||new URL(b).protocol!=="https:"||new URL(a).hostname===new URL(b).hostname)throw Error("TRON independent mainnet nodes not configured");
 return {a,b,genesis};
}
async function rpc(base:string,path:string,body:unknown){
 const headers:Record<string,string>={"content-type":"application/json"};
 const key=Deno.env.get("V4_PREMIUM_TRON_FREE_KEY");
 if(key&&new URL(base).hostname==="api.trongrid.io")headers["TRON-PRO-API-KEY"]=key;
 const response=await fetch(base.replace(/\/$/,"")+"/walletsolidity/"+path,{method:"POST",redirect:"error",headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error("TRON node unavailable");return await response.json();
}
async function inspect(url:string,genesis:string,i:Invoice,hash:string,receiver:string,token:string){
 const [g,r]=await Promise.all([rpc(url,"getblockbynum",{num:0}),rpc(url,"gettransactioninfobyid",{value:hash,visible:false})]);
 if(g.blockID?.toLowerCase()!==genesis||r.id?.toLowerCase()!==hash||r.result==="FAILED"||r.receipt?.result!=="SUCCESS"||!Number.isSafeInteger(r.blockNumber)||r.blockNumber<=0||!Number.isSafeInteger(r.blockTimeStamp))throw Error("No successful solidified receipt");
 if(r.blockTimeStamp<Date.parse(i.created_at)||r.blockTimeStamp>Date.parse(i.expires_at))throw Error("Outside invoice window");
 const block=await rpc(url,"getblockbynum",{num:r.blockNumber,visible:false});
 if(!HASH.test(block.blockID)||block.block_header?.raw_data?.number!==r.blockNumber||block.block_header?.raw_data?.timestamp!==r.blockTimeStamp||!Array.isArray(block.transactions)||!block.transactions.some((t:any)=>t.txID?.toLowerCase()===hash))throw Error("Missing canonical block inclusion");
 const matches=(Array.isArray(r.log)?r.log:[]).map((l:any,index:number)=>({l,index})).filter(({l}:any)=>l.address?.toLowerCase()===token&&l.topics?.length===3&&l.topics[0]?.toLowerCase()===TRANSFER&&l.topics[2]?.toLowerCase()==="0".repeat(24)+receiver&&/^0{24}[0-9a-f]{40}$/i.test(l.topics[1])&&HASH.test(l.data)&&BigInt("0x"+l.data)===BigInt(i.amount_micros));
 if(matches.length!==1)throw Error("No unique matching transfer");
 const {l,index}=matches[0],sender="41"+l.topics[1].slice(-40).toLowerCase();
 if(sender==="41"+"0".repeat(40)||sender==="41"+receiver)throw Error("Invalid sender");
 return {eventId:hash+":"+index,txHash:hash,blockHash:block.blockID.toLowerCase(),sender,chainTimestamp:new Date(r.blockTimeStamp).toISOString(),amountMicros:String(i.amount_micros),token:i.token_identifier,receiver:i.receiver,network:"TRX"};
}
export async function verifyTronInvoice(i:Invoice,tx:string){
 if(i.network!=="TRX"||i.currency!=="USDT"||i.token_identifier!==USDT||!HASH.test(tx)||!/^\d+$/.test(String(i.amount_micros))||!Number.isSafeInteger(Number(i.amount_micros)))throw Error("Invalid TRON invoice");
 const {a,b,genesis}=tronProviders(),hash=tx.toLowerCase(),receiver=await addressHex(i.receiver),token=await addressHex(USDT);
 const [x,y]=await Promise.all([inspect(a,genesis,i,hash,receiver,token),inspect(b,genesis,i,hash,receiver,token)]);
 if(JSON.stringify(x)!==JSON.stringify(y))throw Error("TRON receipt mismatch");return x;
}

// Indexed discovery is not proof; every candidate is independently verified by both SolidityNodes.
export async function discoverTronInvoice(i:Invoice):Promise<string[]>{
 if(i.network!=="TRX"||i.currency!=="USDT"||i.token_identifier!==USDT)throw Error("Invalid route");
 await addressHex(i.receiver);tronProviders();
 const base=Deno.env.get("V4_PREMIUM_TRON_INDEXER")??"https://api.trongrid.io";
 const root=new URL(base);if(root.protocol!=="https:"||root.username||root.password||root.search||root.hash)throw Error("Invalid indexer");
 const min=Date.parse(i.created_at),max=Date.parse(i.expires_at);
 if(!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min>max)throw Error("Invalid window");
 const hashes=new Set<string>(),seen=new Set<string>();
 let cursor="";
 for(let page=0;page<10;page++){
  const url=new URL("/v1/accounts/"+i.receiver+"/transactions/trc20",root);
  url.search=new URLSearchParams({only_confirmed:"true",only_to:"true",contract_address:USDT,min_timestamp:String(min),max_timestamp:String(max),limit:"200",order_by:"block_timestamp,asc",...(cursor?{fingerprint:cursor}:{})}).toString();
  const headers:Record<string,string>={accept:"application/json"};
  const key=Deno.env.get("V4_PREMIUM_TRON_INDEXER_KEY")??(root.hostname==="api.trongrid.io"?Deno.env.get("V4_PREMIUM_TRON_FREE_KEY"):undefined);if(key)headers["TRON-PRO-API-KEY"]=key;
  const r=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("TRON discovery unavailable");
  const body=await r.json();
  if(body.success!==true||!Array.isArray(body.data))throw Error("Invalid TRON history");
  for(const row of body.data){
   if(row.type==="Transfer"&&row.to===i.receiver&&row.token_info?.address===USDT&&Number(row.token_info.decimals)===6&&Number.isSafeInteger(row.block_timestamp)&&row.block_timestamp>=min&&row.block_timestamp<=max&&/^\d+$/.test(String(row.value))&&BigInt(row.value)===BigInt(i.amount_micros)&&HASH.test(row.transaction_id))hashes.add(row.transaction_id.toLowerCase());
  }
  if(hashes.size>20)throw Error("Ambiguous TRON history");
  const next=body.meta?.fingerprint;
  if(!next){if(body.data.length>=200)throw Error("Incomplete TRON history");return [...hashes]}
  if(typeof next!=="string"||next.length>4096||seen.has(next))throw Error("Invalid TRON cursor");
  seen.add(next);cursor=next;
 }
 throw Error("TRON scan pagination limit");
}

export async function probeTronRoute(receiver:string){
 let stage="configuration";
 try{
  const {a,b,genesis}=tronProviders();
  await addressHex(receiver);
  stage="genesis_and_solidified_head";
  const heads=await Promise.all([a,b].map(async u=>{
   const [g,h]=await Promise.all([rpc(u,"getblockbynum",{num:0}),rpc(u,"getnowblock",{})]);
   const n=h.block_header?.raw_data?.number,t=h.block_header?.raw_data?.timestamp;
   if(g.blockID?.toLowerCase()!==genesis||!HASH.test(h.blockID)||!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(t)||Date.now()-t>300000||t>Date.now()+60000)throw Error("Invalid solidified head");
   return n;
  }));
  stage="common_block_and_token";
  const n=Math.min(...heads);
  const results=await Promise.all([a,b].map(async u=>{
   const [block,d]=await Promise.all([rpc(u,"getblockbynum",{num:n,visible:false}),rpc(u,"triggerconstantcontract",{owner_address:receiver,contract_address:USDT,function_selector:"decimals()",parameter:"",visible:true})]);
   if(!HASH.test(block.blockID)||block.block_header?.raw_data?.number!==n||d.result?.result!==true||!HASH.test(d.constant_result?.[0])||BigInt("0x"+d.constant_result[0])!==6n)throw Error("Invalid token or block");
   return block.blockID.toLowerCase();
  }));
  if(results[0]!==results[1])throw Error("Provider disagreement");
  stage="indexed_discovery";
  const now=Date.now();await discoverTronInvoice({network:"TRX",currency:"USDT",receiver,token_identifier:USDT,amount_micros:"1",created_at:new Date(now-60000).toISOString(),expires_at:new Date(now).toISOString()});
  return {ok:true,network:"TRX",token:USDT,decimals:6,solidifiedBlock:n,receiptVerified:false};
 }catch{return {ok:false,network:"TRX",token:USDT,stage,receiptVerified:false}}
}
