// F03 Order #1 independent TESTNET receipt audit. Strictly read-only; no keys or broadcasts.
const API = "https://testnet.toncenter.com/api/v2";
import { Address } from "@ton/core";
const vault=Address.parse("kQBrQl9CfzSjcGheDIVRORiXWIcfxUoEyeaO5WL1UDbq_Qxi");
const buyer=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
const sleep = ms=>new Promise(r=>setTimeout(r,ms));
const norm = v=>{try{return Address.parse(v).toRawString().toLowerCase()}catch{return null}};
const msgs = v=>Array.isArray(v)?v:Object.values(v??{});
async function rpc(method, params={}){
  const url=new URL(API+"/"+method);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  for(let n=0;n<6;n++){
    let res;
    try { res=await fetch(url,{headers:process.env.TONCENTER_TESTNET_API_KEY?{"X-API-Key":process.env.TONCENTER_TESTNET_API_KEY}:{},redirect:"error"}); } catch(e) { if(n===5)throw Error(method+" network failure: "+e.message); await sleep(Math.min(1500*2**n,16000)); continue; }
    if(res.ok){const body=await res.json();if(body.ok!==true)throw Error(method+" RPC not ok");return body.result;}
    if(![429,500,502,503,504,542].includes(res.status)||n===5)throw Error(method+" HTTP "+res.status+" for address "+params.address+" limit "+params.limit);
    await sleep(Math.min(1500*2**n,16000));
  }
}
// TonAPI testnet is an independent read-only source when Toncenter history fails.
// Normalize both APIs into the same transaction/message shape before strict matching.
const TONAPI="https://testnet.tonapi.io/v2";
function hashHex(value){
  if(!value)return null;
  if(/^[a-f0-9]{64}$/i.test(value))return value.toLowerCase();
  try{return Buffer.from(value.replace(/-/g,"+").replace(/_/g,"/"),"base64").toString("hex")}catch{return null}
}
function normalizeTonapiMessage(m){
  if(!m)return null;
  return {source:m.source?.address??m.source??null,destination:m.destination?.address??m.destination??null,
    value:String(m.value??0),hash:hashHex(m.hash),
    msg_data:{body:m.raw_body??m.message_content?.body??null},bounced:m.bounced??false};
}
async function tonapiHistory(address){
  const all=[];let before=null;
  for(let page=0;page<8;page++){
    const url=new URL(TONAPI+"/blockchain/accounts/"+encodeURIComponent(address.toRawString())+"/transactions");
    url.searchParams.set("limit","100");
    if(before!==null)url.searchParams.set("before_lt",String(before));
    let response;
    for(let attempt=0;attempt<3;attempt++){
      response=await fetch(url,{redirect:"error"});
      if(response.ok)break;
      if(![429,500,502,503,504].includes(response.status)||attempt===2)throw Error("TonAPI testnet history HTTP "+response.status);
      await sleep(1000*(attempt+1));
    }
    const json=await response.json(),batch=json.transactions;
    if(!Array.isArray(batch))throw Error("TonAPI testnet history response invalid");
    for(const t of batch)all.push({transaction_id:{hash:hashHex(t.hash),lt:String(t.lt)},
      in_msg:normalizeTonapiMessage(t.in_msg),
      out_msgs:(t.out_msgs??[]).map(normalizeTonapiMessage),
      description:t.description,
      compute_phase:t.compute_phase});
    if(batch.length<100)break;
    const last=batch.at(-1)?.lt;
    if(!last||String(last)===String(before))break;
    before=last;
  }
  console.log("F03_HISTORY_PROVIDER: TonAPI testnet");
  return all;
}
async function scanHistory(address){
  try{
    // First try a bounded Toncenter request. Never paginate into persistent HTTP 500.
    const batch=await rpc("getTransactions",{address:address.toRawString(),limit:20});
    if(!Array.isArray(batch))throw Error("Toncenter history invalid");
    // Prefer independent provider for full history, falling back to the available first page.
    try{return await tonapiHistory(address)}catch(e){
      console.error("F03_TONAPI_FALLBACK_WARNING: "+e.message);
      console.log("F03_HISTORY_PROVIDER: Toncenter limited first page");
      return batch;
    }
  }catch(e){
    console.error("F03_TONCENTER_HISTORY_UNAVAILABLE: "+e.message);
    return await tonapiHistory(address);
  }
}
async function main(){
 const outbound=await scanHistory(vault);
 const inbound=await scanHistory(buyer);
 const candidates=[];
 for(const tx of outbound){
  for(const m of msgs(tx.out_msgs)){
   if(norm(m.destination)!==buyer.toRawString()||norm(m.source)!==vault.toRawString())continue;
   const h=hashHex(m.hash);
   if(!/^[a-f0-9]{64}$/.test(h??''))throw Error("Missing message hash");
   const matches=inbound.filter(t=>hashHex(t.in_msg?.hash)===h&&norm(t.in_msg?.source)===vault.toRawString()&&norm(t.in_msg?.destination)===buyer.toRawString()&&String(t.in_msg?.value)===String(m.value));
   candidates.push({amountNano:String(m.value),messageHash:h,dispatchHash:hashHex(tx.transaction_id?.hash),dispatchLt:tx.transaction_id?.lt,dispatchAborted:tx.description?.aborted??null,receiptMatches:matches.map(t=>({hash:hashHex(t.transaction_id?.hash),lt:t.transaction_id?.lt,bounced:t.in_msg?.bounced??null,aborted:t.description?.aborted??null,computeExit:t.compute_phase?.exit_code??null})),body:m.msg_data?.body??null});
  }
 }
 console.log(JSON.stringify({networkGlobalId:-3,orderId:1,vault:vault.toRawString(),buyer:buyer.toRawString(),vaultHistoryCount:outbound.length,buyerHistoryCount:inbound.length,candidates,refundFinalityVerified:false,maySign:false,retryAuthorized:false,noTransactionSent:true},null,2));
 if(!candidates.length)throw Error("No Vault-to-buyer candidate observed; refund not proven");
}
main().catch(e=>{console.error("F03_REFUND_DISCOVERY_BLOCKED: "+e.message);process.exitCode=1});
