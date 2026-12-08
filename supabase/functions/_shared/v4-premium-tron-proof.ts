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
 const a=Deno.env.get("V4_PREMIUM_TRON_RPC"),b=Deno.env.get("V4_PREMIUM_TRON_RPC_SECONDARY"),genesis=Deno.env.get("V4_PREMIUM_TRON_GENESIS_ID")?.toLowerCase();
 if(!a||!b||!genesis||!HASH.test(genesis)||new URL(a).protocol!=="https:"||new URL(b).protocol!=="https:"||new URL(a).hostname===new URL(b).hostname)throw Error("TRON independent mainnet nodes not configured");
 return {a,b,genesis};
}
async function rpc(base:string,path:string,body:unknown){
 const response=await fetch(base.replace(/\/$/,"")+"/walletsolidity/"+path,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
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
