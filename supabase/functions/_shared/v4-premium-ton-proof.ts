// TON USDT credit-side verification. Two independent trusted mainnet indexers;
// not a cryptographic lite-server inclusion proof. Keep disabled pending live acceptance.
import { Address, beginCell, Cell } from "npm:@ton/core@0.63.1";
import { Buffer } from "node:buffer";
const MASTER="EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs";
const raw=(x:string)=>Address.parse(x).toRawString();
const HASH=/^[0-9a-f]{64}$/i;
function hash(x:unknown){if(typeof x!=="string")throw Error("Invalid hash");if(HASH.test(x))return x.toLowerCase();const b=Buffer.from(x,"base64");if(b.length!==32)throw Error("Invalid hash");return b.toString("hex")}
type Invoice={network:string;currency:string;receiver:string;token_identifier:string;amount_micros:string|number;created_at:string;expires_at:string};
type Provider={v2:string;v3:string;key?:string};
export function tonProviders():Provider[]{
 const out=["PRIMARY","SECONDARY"].map(s=>({v2:Deno.env.get("V4_PREMIUM_TON_V2_"+s)??(s==="PRIMARY"?"https://toncenter.com/api/v2":""),v3:Deno.env.get("V4_PREMIUM_TON_V3_"+s)??(s==="PRIMARY"?"https://toncenter.com/api/v3":""),key:Deno.env.get("V4_PREMIUM_TON_KEY_"+s)??(s==="PRIMARY"?Deno.env.get("TONCENTER_API_KEY"):undefined)}));
 for(const p of out)for(const u of [p.v2,p.v3]){const n=new URL(u);if(n.protocol!=="https:"||n.username||n.password||n.search||n.hash)throw Error("Invalid TON provider")}
 if(new URL(out[0].v2).hostname===new URL(out[1].v2).hostname||new URL(out[0].v3).hostname===new URL(out[1].v3).hostname)throw Error("Independent TON providers required");
 return out;
}
async function request(p:Provider,version:"v2"|"v3",method:string,params:Record<string,string>,body?:unknown){
 const url=new URL(p[version].replace(/\/$/,"")+"/"+method);url.search=new URLSearchParams(params).toString();
 const headers:Record<string,string>={accept:"application/json"};if(p.key)headers["X-API-Key"]=p.key;
 if(body)headers["content-type"]="application/json";
 let r:Response;
 try{r=await fetch(url,{headers,method:body?"POST":"GET",...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(8000)})}catch{throw Error("TON "+method+" transport failure")}
 if(!r.ok)throw Error("TON "+method+" HTTP "+r.status);
 try{return await r.json()}catch{throw Error("TON "+method+" invalid JSON")}
}
async function wallet(p:Provider,owner:string){
 const slice=beginCell().storeAddress(Address.parse(owner)).endCell().toBoc().toString("base64");
 const r=await request(p,"v2","runGetMethod",{}, {address:MASTER,method:"get_wallet_address",stack:[["tvm.Slice",slice]]});
 const x=r.result;
 if(r.ok!==true||x?.exit_code!==0||!Array.isArray(x.stack)||x.stack.length!==1||!["cell","slice"].includes(x.stack[0][0]))throw Error("Master getter failed");
 const boc=x.stack[0][1]?.bytes;
 if(typeof boc!=="string")throw Error("Missing wallet");
 return Cell.fromBoc(Buffer.from(boc,"base64"))[0].beginParse().loadAddress().toRawString();
}
export async function resolvePremiumUsdtSenderWallet(owner:string) {
 const [a,b]=await Promise.all(tonProviders().map(p=>wallet(p,owner)));
 if(a!==b||a===raw(owner)||a===raw(MASTER))throw Error("USDT wallet provider disagreement");
 return Address.parse(a).toString({bounceable:true});
}
function validate(i:Invoice){
 if(i.network!=="TON"||i.currency!=="USDT"||raw(i.token_identifier)!==raw(MASTER)||!/^\d+$/.test(String(i.amount_micros))||BigInt(i.amount_micros)<=0n||!Number.isSafeInteger(Number(i.amount_micros)))throw Error("Invalid TON invoice");
 return {start:Math.ceil(Date.parse(i.created_at)/1000),end:Math.floor(Date.parse(i.expires_at)/1000)};
}
function transfer(tx:any,i:Invoice){
 const m=tx.in_msg;if(!m||m.bounced!==false||typeof m.message_content?.body!=="string")return null;
 const s=Cell.fromBoc(Buffer.from(m.message_content.body,"base64"))[0].beginParse();
 if(s.remainingBits<32||s.loadUint(32)!==0x178d4519)return null;
 s.loadUintBig(64);const amount=s.loadCoins();const sender=s.loadAddress().toRawString();
 if(amount!==BigInt(i.amount_micros))return null;
 return {sender,source:raw(m.source),messageHash:hash(m.hash)};
}
// Secondary historical v3 block access may be forbidden by the provider plan.
 // Keep both transaction/wallet proofs and primary block verification; only substitute
 // an independent, fixed-host historical block endpoint for the secondary block lookup.
export async function premiumTonMasterchainHash(p:Provider,ref:number,allowHistoricalFallback:boolean):Promise<string>{
 if(!Number.isSafeInteger(ref)||ref<1)throw Error("Invalid masterchain sequence");
 let block:any;
 try{block=await request(p,"v3","blocks",{workchain:"-1",seqno:String(ref),limit:"2"})}
 catch(cause){
  if(!allowHistoricalFallback||!(cause instanceof Error)||cause.message!=="TON blocks HTTP 403")throw cause;
  const primary=tonProviders()[0];
  if(new URL(primary.v3).hostname==="tonapi.io")throw Error("Independent historical block source required");
  const r=await fetch("https://tonapi.io/v2/blockchain/blocks/(-1,8000000000000000,"+ref+")",{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("TON historical fallback unavailable");
  const b=await r.json();
  if(b?.global_id!==-239||b.workchain_id!==-1||b.shard!=="8000000000000000"||b.seqno!==ref||typeof b.root_hash!=="string"||!HASH.test(b.root_hash))throw Error("Invalid historical fallback block");
  return hash(b.root_hash);
 }
 if(!Array.isArray(block.blocks)||block.blocks.length!==1||block.blocks[0].global_id!==-239||block.blocks[0].seqno!==ref)throw Error("Missing masterchain block");
 return hash(block.blocks[0].root_hash);
}
async function inspect(p:Provider,i:Invoice,txHash:string,allowHistoricalFallback=false){
 const {start,end}=validate(i),dest=await wallet(p,i.receiver);
 const [r,mc]=await Promise.all([request(p,"v3","transactions",{account:dest,hash:txHash,limit:"2"}),request(p,"v3","masterchainInfo",{})]);
 if(!Array.isArray(r.transactions)||r.transactions.length!==1)throw Error("Missing receiving transaction");
 const tx=r.transactions[0],ref=tx.mc_block_seqno;
 if(hash(tx.hash)!==txHash||raw(tx.account)!==dest||!Number.isSafeInteger(tx.now)||tx.now<start||tx.now>end||tx.description?.aborted!==false||tx.description?.compute_ph?.success!==true||tx.description?.action?.success!==true||raw(tx.in_msg.destination)!==dest)throw Error("Receiving transaction not successful");
 if(mc.last?.global_id!==-239||mc.last?.workchain!==-1||!Number.isSafeInteger(ref)||ref<1||mc.last.seqno<ref+2)throw Error("Masterchain reference not mature");
 const tr=transfer(tx,i);if(!tr||tr.sender===raw(i.receiver)||await wallet(p,tr.sender)!==tr.source)throw Error("Invalid jetton wallet source");
 const blockHash=await premiumTonMasterchainHash(p,ref,allowHistoricalFallback);
 return {eventId:txHash+":0",txHash,blockHash,sender:tr.sender,chainTimestamp:new Date(tx.now*1000).toISOString(),amountMicros:String(i.amount_micros),token:i.token_identifier,receiver:i.receiver,network:"TON",receiverJettonWallet:dest,messageHash:tr.messageHash,masterchainSeqno:ref};
}
export async function verifyTonInvoice(i:Invoice,tx:string){
 if(!HASH.test(tx))throw Error("Invalid TON transaction hash");
 const [a,b]=await Promise.all(tonProviders().map(async(p,index)=>{
  try{return await inspect(p,i,tx.toLowerCase(),index===1)}catch(cause){
   const m=cause instanceof Error?cause.message:"";
   const known=/^(?:Invalid hash|Invalid TON invoice|Master getter failed|Missing wallet|Missing receiving transaction|Receiving transaction not successful|Masterchain reference not mature|Invalid jetton wallet source|Missing masterchain block|Invalid masterchain sequence|Independent historical block source required|TON historical fallback unavailable|Invalid historical fallback block|TON (?:runGetMethod|transactions|masterchainInfo|blocks) (?:HTTP [1-5][0-9]{2}|transport failure|invalid JSON))$/;
   console.warn("Premium TON proof provider="+(index===0?"primary":"secondary")+" reason="+(known.test(m)?m:"unexpected receipt schema"));
   throw cause;
  }
 }));
 if(JSON.stringify(a)!==JSON.stringify(b))throw Error("TON provider disagreement");return a;
}
export async function discoverTonInvoice(i:Invoice):Promise<string[]>{
 const {start,end}=validate(i),p=tonProviders()[0],dest=await wallet(p,i.receiver);
 const hashes=new Set<string>(),seen=new Set<string>();
 for(let page=0;page<10;page++){
  const r=await request(p,"v3","transactions",{account:dest,start_utime:String(start),end_utime:String(end),sort:"asc",limit:"100",offset:String(page*100)});
  if(!Array.isArray(r.transactions))throw Error("Invalid history");
  for(const tx of r.transactions){
   const h=hash(tx.hash);if(seen.has(h))throw Error("Unstable pagination");seen.add(h);
   if(tx.description?.aborted===false&&transfer(tx,i))hashes.add(h);
  }
  if(hashes.size>20)throw Error("Ambiguous TON history");
  if(r.transactions.length<100)return [...hashes];
 }
 throw Error("TON history pagination limit");
}

export async function probeTonRoute(receiver:string){
 let stage="configuration";
 try{
  const providers=tonProviders();
  stage="masterchain_and_wallet_getter";
  const heads=await Promise.all(providers.map(async p=>{
   const [mc,dest]=await Promise.all([request(p,"v3","masterchainInfo",{}),wallet(p,receiver)]);
   if(mc.last?.global_id!==-239||mc.last?.workchain!==-1||!Number.isSafeInteger(mc.last.seqno)||mc.last.seqno<3)throw Error("Invalid masterchain identity");
   return {seq:mc.last.seqno,dest};
  }));
  if(heads[0].dest!==heads[1].dest)throw Error("Wallet disagreement");
  const seq=Math.min(...heads.map(x=>x.seq))-2;
  stage="common_block_and_history";
  const now=Math.floor(Date.now()/1000);
  const blocks=await Promise.all(providers.map(async p=>{
   const [b,h]=await Promise.all([request(p,"v3","blocks",{workchain:"-1",seqno:String(seq),limit:"2"}),request(p,"v3","transactions",{account:heads[0].dest,start_utime:String(now-60),end_utime:String(now),limit:"10",sort:"asc"})]);
   if(!Array.isArray(b.blocks)||b.blocks.length!==1||b.blocks[0].global_id!==-239||b.blocks[0].seqno!==seq||!Array.isArray(h.transactions))throw Error("Invalid block or history");
   return hash(b.blocks[0].root_hash);
  }));
  if(blocks[0]!==blocks[1])throw Error("Provider disagreement");
  return {ok:true,network:"TON",token:MASTER,masterchainSeqno:seq,receiverJettonWallet:heads[0].dest,receiptVerified:false};
 }catch{return {ok:false,network:"TON",token:MASTER,stage,receiptVerified:false}}
}
