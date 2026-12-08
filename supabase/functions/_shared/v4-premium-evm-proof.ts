const CHAIN_IDS: Record<string,number> = {ETH:1,POL:137,BSC:56,Base:8453};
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
 const key=i.network.toUpperCase(),a=Deno.env.get("V4_PREMIUM_RPC_"+key),b=Deno.env.get("V4_PREMIUM_RPC_"+key+"_SECONDARY");
 if(!a||!b||a===b||new URL(a).protocol!=="https:"||new URL(b).protocol!=="https:"||new URL(a).host===new URL(b).host)throw Error("Independent RPCs not configured");
 const [x,y]=await Promise.all([inspect(a,i,hash.toLowerCase()),inspect(b,i,hash.toLowerCase())]);
 if(JSON.stringify(x)!==JSON.stringify(y))throw Error("RPC evidence mismatch");
 return x;
}
