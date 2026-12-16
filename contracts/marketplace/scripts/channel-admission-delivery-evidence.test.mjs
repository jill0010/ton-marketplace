import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {collectDeliveryObservation,deliveryObservationBytes,verifyDeliveryObservationPair} from "./channel-admission-delivery-evidence.mjs";
const uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const pin={candidateId:uid(1),attemptId:uid(2),reviewId:uid(3),previousEventId:"1",chainEventId:"2",archiveHash:"a".repeat(64),chatId:"-100123",chatType:"channel",username:"fixture_chat",sellerId:"101",recipientId:"102"};
const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
const config={fixtureOnly:true,networkGlobalId:-3,allowedTestChats:[pin.chatId],observers:keys.map((k,i)=>({sourceId:"observer_"+i,botId:String(201+i),publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")}))};
const now=1700000000;
async function packet(index,recipientOwner=true){
 const bot=config.observers[index].botId;
 const read=async(method,args)=>method==="getMe"?{id:Number(bot),is_bot:true}:method==="getChat"?{id:Number(pin.chatId),type:pin.chatType,username:pin.username}:{user:{id:Number(args.user_id)},status:args.user_id===bot?"administrator":args.user_id===pin.recipientId?(recipientOwner?"creator":"member"):(recipientOwner?"member":"creator")};
 const p=await collectDeliveryObservation({config,pin,index,observationId:uid(10+index),read,clock:()=>now});
 return {...p,signature:sign(null,deliveryObservationBytes(p),keys[index].privateKey).toString("hex")};
}
test("independent signed observers bind exact candidate, parties, latest chain event and freshness",async()=>{
 const packets=[await packet(0),await packet(1)],args={config,pin,packets,now},r=verifyDeliveryObservationPair(args);
 assert.equal(r.observedOutcome,"recipient_owner");assert.equal(r.independentLiveOwnershipVerified,false);assert.equal(r.realOrderCreated,false);
 for(const patch of [{now:now+31},{pin:{...pin,chainEventId:"3"}},{config:{...config,allowedTestChats:[]}},{config:{...config,observers:[config.observers[0],config.observers[0]]}},{packets:[packets[0],{...packets[1],signature:"0".repeat(128)}]},{packets:[packets[0],packets[0]]}])assert.throws(()=>verifyDeliveryObservationPair({...args,...patch}));
 assert.equal(verifyDeliveryObservationPair({...args,packets:[packets[0],await packet(1,false)]}).observedOutcome,"unknown_owner");
});
test("read-only observation rejects wrong bot identity and never consults arbitrary chat",async()=>{
 let calls=0;await assert.rejects(collectDeliveryObservation({config,pin,index:0,observationId:uid(12),read:async()=>{calls++;return {id:999,is_bot:true}},clock:()=>now}),/Wrong observer/);assert.equal(calls,1);
 await assert.rejects(collectDeliveryObservation({config,pin:{...pin,chatId:"-100999"},index:0,observationId:uid(12),read:async()=>{throw Error("Unexpected read")},clock:()=>now}),/test-chat/);
});
