// P3.6 B: separately configured read-only Telegram observations.
 // No token persistence, ownership transfer, notification, signing key custody or funds.
import {createHash,createPublicKey,verify} from "node:crypto";
const check=(v,m)=>{if(!v)throw Error(m)};
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&!/^0+$/.test(x.replaceAll("-",""));
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const id=x=>typeof x==="string"&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const event=x=>typeof x==="string"&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const source=x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x);
const status=new Set(["creator","administrator","member","restricted","left","kicked"]);
const hash=b=>createHash("sha256").update(b).digest("hex");
const keys=["candidateId","attemptId","reviewId","previousEventId","chainEventId","archiveHash","chatId","chatType","username","sellerId","recipientId"];
function binding(b){
 check(uuid(b?.candidateId)&&uuid(b.attemptId)&&uuid(b.reviewId)&&event(b.previousEventId)&&event(b.chainEventId)&&hex(b.archiveHash)&&typeof b.chatId==="string"&&/^-[1-9][0-9]{0,15}$/.test(b.chatId)&&Number.isSafeInteger(Number(b.chatId))&&["channel","supergroup"].includes(b.chatType)&&/^[a-z0-9_]{1,32}$/.test(b.username)&&id(b.sellerId)&&id(b.recipientId)&&b.sellerId!==b.recipientId,"Invalid immutable delivery binding");
 return Object.fromEntries(keys.map(k=>[k,b[k]]));
}
function policy(config,b){
 check(config?.fixtureOnly===true&&config.networkGlobalId===-3&&Array.isArray(config.allowedTestChats)&&config.allowedTestChats.includes(b.chatId)&&Array.isArray(config.observers)&&config.observers.length===2,"Explicit test-chat observer policy required");
 const a=config.observers;
 check(a.every(x=>source(x?.sourceId)&&id(x.botId)&&hex(x.publicKey)&&![b.sellerId,b.recipientId].includes(x.botId))&&["sourceId","botId","publicKey"].every(k=>a[0][k]!==a[1][k]),"Distinct independent observer identities and keys required");
 return a;
}
function member(m,i){check(m&&String(m.user?.id)===i&&status.has(m.status),"Missing exact Telegram membership");return m.status}
function chat(m,b){check(m&&String(m.id)===b.chatId&&m.type===b.chatType&&typeof m.username==="string"&&m.username.toLowerCase()===b.username,"Chat identity changed")}
function outcome(s,r){return s==="creator"&&r==="creator"?"unknown_owner":r==="creator"?"recipient_owner":s==="creator"?"seller_owner":"other_owner"}
// Read adapter accepts only the three read methods. Each independent operator
// owns its bot and private attestation key; this code never accepts a signing key.
export async function collectDeliveryObservation({config,pin,index,observationId,read,clock=()=>Math.floor(Date.now()/1000)}={}){
 const b=binding(pin),p=policy(config,b)[index];
 check(p&&uuid(observationId)&&typeof read==="function","Invalid observer");
 const start=clock(),me=await read("getMe",{});
 check(me?.is_bot===true&&String(me.id)===p.botId,"Wrong observer bot");
 chat(await read("getChat",{chat_id:b.chatId}),b);
 chat(await read("getChat",{chat_id:"@"+b.username}),b);
 check(member(await read("getChatMember",{chat_id:b.chatId,user_id:p.botId}),p.botId)==="administrator","Observer must be administrator");
 const sellerStatus=member(await read("getChatMember",{chat_id:b.chatId,user_id:b.sellerId}),b.sellerId);
 const recipientStatus=member(await read("getChatMember",{chat_id:b.chatId,user_id:b.recipientId}),b.recipientId);
 const observedAt=clock();check(Number.isSafeInteger(start)&&Number.isSafeInteger(observedAt)&&observedAt>=start&&observedAt-start<=15,"Observation window exceeded");
 return Object.freeze({...b,sourceId:p.sourceId,botId:p.botId,observationId,observedAt,sellerStatus,recipientStatus,outcome:outcome(sellerStatus,recipientStatus),fixtureOnly:true,networkGlobalId:-3});
}
// Fixed ordered encoding, not coordinator-controlled JSON serialization.
export function deliveryObservationBytes(packet){
 const b=binding(packet);
 check(source(packet.sourceId)&&id(packet.botId)&&uuid(packet.observationId)&&Number.isSafeInteger(packet.observedAt)&&packet.observedAt>0&&status.has(packet.sellerStatus)&&status.has(packet.recipientStatus)&&packet.outcome===outcome(packet.sellerStatus,packet.recipientStatus)&&packet.fixtureOnly===true&&packet.networkGlobalId===-3,"Invalid observation packet");
 return Buffer.from(JSON.stringify(["freegment:offchain:delivery-observation:v1",...keys.map(k=>b[k]),packet.sourceId,packet.botId,packet.observationId,packet.observedAt,packet.sellerStatus,packet.recipientStatus,packet.outcome]));
}
export function verifyDeliveryObservationPair({config,pin,packets,now=Math.floor(Date.now()/1000)}={}){
 const b=binding(pin),p=policy(config,b);
 check(Number.isSafeInteger(now)&&Array.isArray(packets)&&packets.length===2,"Two independently signed observations required");
 const verified=p.map((o,i)=>{
  const packet=packets[i],bytes=deliveryObservationBytes(packet);
  check(keys.every(k=>packet[k]===b[k])&&packet.sourceId===o.sourceId&&packet.botId===o.botId&&packet.observedAt<=now&&packet.observedAt>=now-30&&typeof packet.signature==="string"&&/^[0-9a-f]{128}$/.test(packet.signature),"Observation binding or freshness mismatch");
  const key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+o.publicKey,"hex"),format:"der",type:"spki"});
  check(verify(null,bytes,key,Buffer.from(packet.signature,"hex")),"Observer signature mismatch");
  return {sourceId:o.sourceId,botId:o.botId,publicKey:o.publicKey,observationId:packet.observationId,observedAt:packet.observedAt,sellerStatus:packet.sellerStatus,recipientStatus:packet.recipientStatus,outcome:packet.outcome,signature:packet.signature,packetHash:hash(Buffer.concat([bytes,Buffer.from(packet.signature,"hex")]))};
 });
 check(verified[0].observationId!==verified[1].observationId&&verified[0].packetHash!==verified[1].packetHash&&Math.abs(verified[0].observedAt-verified[1].observedAt)<=15,"Observations are not independent or contemporaneous");
 const observedOutcome=verified[0].outcome===verified[1].outcome?verified[0].outcome:"unknown_owner";
 const e={...b,fixtureOnly:true,networkGlobalId:-3,independentLiveOwnershipVerified:false,observedOutcome,observers:verified};
 return Object.freeze({...e,observationHash:hash(JSON.stringify(e)),paymentConfirmed:false,realOrderCreated:false,mayNotifyDelivery:false,mayBroadcast:false,refundAuthorized:false});
}
