// Locator scan only; a matching API row cannot unlock a contact.
import {Address,Cell,beginCell} from "@ton/core";
import {verifyNegotiationReceipt} from "./v4-negotiation-proof.mjs";
const RAW=/^0:[0-9a-f]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function raw(a){return Address.parse(a).toRawString().toLowerCase();}
function hex(value){
 if(typeof value!=="string")throw Error("Missing hash");
 if(/^[0-9a-f]{64}$/i.test(value))return value.toLowerCase();
 const b=Buffer.from(value,"base64");if(b.length!==32)throw Error("Invalid hash");return b.toString("hex");
}
export async function locateNegotiationReceipt(order,{fetcher=fetch,apiKey=process.env.TONCENTER_MAINNET_API_KEY??process.env.TONCENTER_API_KEY}={}){
 if(!UUID.test(order.id)||!UUID.test(order.payment_ref)||!RAW.test(order.buyer_raw)||!RAW.test(order.treasury_raw)||order.buyer_raw===order.treasury_raw||String(order.amount_nano)!=="1000000000")throw Error("Invalid negotiation identity");
 const start=Math.floor(Date.parse(order.created_at)/1000),end=Math.floor(Date.parse(order.expires_at)/1000);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start||end-start>301)throw Error("Invalid negotiation window");
 const expected=beginCell().storeUint(0,32).storeStringTail("v4-negotiation:"+order.payment_ref).endCell().hash().toString("hex");
 const found=new Set();
 for(let page=0;page<4;page++){
  const url=new URL("https://toncenter.com/api/v3/transactions");
  for(const [k,v] of Object.entries({account:order.treasury_raw,start_utime:start,end_utime:end,sort:"asc",limit:100,offset:page*100}))url.searchParams.set(k,String(v));
  const response=await fetcher(url.href,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json",...(apiKey?{"X-API-Key":apiKey}:{})}});
  if(!response.ok)throw Error("Negotiation locator unavailable");
  const body=await response.json();
  if(!Array.isArray(body.transactions)||body.transactions.length>100)throw Error("Invalid negotiation locator page");
  for(const tx of body.transactions){
   const m=tx.in_msg;
   if(!m||m.bounced===true||String(m.value)!=="1000000000")continue;
   try{
    if(raw(tx.account)!==order.treasury_raw||raw(m.source)!==order.buyer_raw||raw(m.destination)!==order.treasury_raw)continue;
    if(Cell.fromBase64(m.message_content.body).hash().toString("hex")!==expected)continue;
    found.add(hex(tx.hash));
   }catch{/* index rows are untrusted */}
  }
  if(body.transactions.length<100)break;
  if(page===3)throw Error("Negotiation locator window exceeds scan bound");
 }
 if(found.size>1)throw Error("Ambiguous negotiation receipts; review required");
 return [...found][0]??null;
}
export async function runNegotiationObserverOnce({token,anonKey,binary,config,after=null,fetcher=fetch,locate=locateNegotiationReceipt,verify=verifyNegotiationReceipt}={}){
 if(typeof token!=="string"||token.length<48||token.length>256||typeof anonKey!=="string"||anonKey.length<20||typeof binary!=="string"||typeof config!=="string"||(after!==null&&!UUID.test(after)))throw Error("Negotiation observer not configured");
 async function request(body){
  const response=await fetcher("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-negotiation-finality",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{"content-type":"application/json",apikey:anonKey,authorization:"Bearer "+anonKey,"x-v4-negotiation-proof-token":token},body:JSON.stringify(body)});
  if(!response.ok)throw Error("Negotiation gateway unavailable");
  const data=await response.json();
  if(data?.success!==true||data.mayBroadcast!==false)throw Error("Invalid negotiation gateway response");return data;
 }
 const {orders}=await request({action:"pending",after});
 if(!Array.isArray(orders)||orders.length>5)throw Error("Invalid pending negotiation batch");
 let previous=after;for(const row of orders){if(!UUID.test(row.id)||(previous!==null&&row.id<=previous))throw Error("Invalid negotiation cursor ordering");previous=row.id;}
 let finalized=0,deferred=0;
 for(const order of orders){
  try{
   const hash=await locate(order,{fetcher});
   if(!hash){deferred++;continue;}
   const claim=await verify({order,transactionHash:hash,binary,config});
   if(claim?.id!==order.id||claim.tx_hash!==hash||claim.payment_ref!==order.payment_ref||claim.buyer_raw!==order.buyer_raw||claim.treasury_raw!==order.treasury_raw)throw Error("Proof identity conflict");
   await request(claim);finalized++;
  }catch{deferred++;}
 }
 return {scanned:orders.length,finalized,deferred,nextAfter:orders.length===5?previous:null,maySign:false,mayBroadcast:false};
}
