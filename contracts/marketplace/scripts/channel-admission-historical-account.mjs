// Historical account preimages are untrusted until matched to the exact
// state update of an independently authenticated transaction. No RPC writes.
import {Cell,loadAccount} from "@ton/core";
import {normalizeLiteBlock,decodeRawLiteBytes} from "./v3-testnet-live-proof-acquire.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
const need=(x,m)=>{if(!x)throw Error(m)};
export function matchHistoricalAccountPreimage(bytes,account,expectedHash){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=8*1024*1024&&Buffer.isBuffer(expectedHash)&&expectedHash.length===32,"Invalid account evidence");
 const roots=Cell.fromBoc(bytes);need(roots.length===1&&!roots[0].isExotic&&roots[0].hash().equals(expectedHash),"Historical account hash mismatch");
 const s=roots[0].beginParse();need(s.loadBit(),"Missing account");const a=loadAccount(s);s.endParse();
 need(a.addr.toRawString()===account&&a.storage.state.type==="active","Historical account identity mismatch");
 return bytes;
}
export async function acquireHistoricalAdmissionAccounts({account,anchor,transaction,fetcher=fetch,locatorReader}={}){
 need(typeof account==="string"&&/^0:[0-9a-f]{64}$/.test(account)&&Buffer.isBuffer(transaction?.stateUpdate?.oldHash)&&Buffer.isBuffer(transaction?.stateUpdate?.newHash)&&!transaction.stateUpdate.oldHash.equals(transaction.stateUpdate.newHash),"Exact changed transaction state required");
 const mc=parseLiteBlockId(anchor,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(mc);
 const seq=Number(m[1]);need(seq>4,"Historical anchor too early");
 const reader=locatorReader??createFixtureLocatorReader({apiKey:undefined});
 const read=async id=>{
  const q=id.replace("):",",").replace(/:([0-9A-F]{64})$/,",$1)");
  const url="https://testnet.tonapi.io/v2/liteserver/get_account_state/"+encodeURIComponent(account)+"?target_block="+encodeURIComponent(q);
  const r=await fetcher(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"application/json"}});
  need(r.ok,"Historical account unavailable");const str=await r.text();need(Buffer.byteLength(str)<=20*1024*1024,"Oversized historical response");const v=JSON.parse(str);
  need(normalizeLiteBlock(v.id,-1)===id,"Historical account anchor mismatch");return decodeRawLiteBytes(v.state);
 };
 const next=matchHistoricalAccountPreimage(await read(mc),account,transaction.stateUpdate.newHash);
 // The end of a prior MC block may not be the instant before this TX.
 // Never substitute a nearby state. Search a small, explicit window only.
 for(let offset=1;offset<=4;offset++){
  try{
   const r=await reader.get("/api/v2/lookupBlock",{workchain:-1,shard:"-9223372036854775808",seqno:seq-offset});
   need(r.ok===true&&r.result?.seqno===seq-offset,"Previous anchor lookup mismatch");
   const id=normalizeLiteBlock(r.result,-1),old=matchHistoricalAccountPreimage(await read(id),account,transaction.stateUpdate.oldHash);
   return Object.freeze({old,next,oldAnchor:id,newAnchor:mc,preimagesMatched:true,mayMarkPaid:false,mayBroadcast:false});
  }catch{/* Missing or nonmatching preimage is never accepted. */}
 }
 throw Error("Exact historical pre-state unavailable in bounded search");
}
