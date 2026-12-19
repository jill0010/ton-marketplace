import {reviewTelegramFixture,telegramFixtureIntentHash,observationBytes,type Intent,type Kind,type Observation,type Signed} from "./telegram-asset-authority.review.ts";
export const assert=(v:unknown)=>{if(!v)throw Error("Assertion failed")};
export const now=1800000000,id=()=>crypto.randomUUID();
export async function fixture(kind:Kind="channel",options:{time?:number;assetId?:string;action?:Intent["action"];revision?:string;actor?:string;session?:string;identityRevision?:string;issuedAt?:number}={}){
 const now=options.time??1800000000;
 const i:Intent={kind,assetId:options.assetId??(kind==="channel"||kind==="group"?"-100123456789":kind==="bot"?"123456789":"fixture-gift-1"),actor:options.actor??id(),session:options.session??id(),telegramId:"12345",identityRevision:options.identityRevision??"1",order:id(),revision:options.revision??"1",action:options.action??"review_listing",nonce:id().replaceAll("-","")+id().replaceAll("-",""),issuedAt:options.issuedAt??now-1,expiresAt:now+100};
 const keys=await Promise.all([0,1].map(()=>crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as Promise<CryptoKeyPair>)),pins=keys.map((x,n)=>({source:"observer-"+n,key:x.publicKey}));
 const expected=await telegramFixtureIntentHash(i);
 const evidence:Observation["ownerEvidence"]=kind==="bot"?"botfather_owner":kind==="native_gift"?"native_gift_owner":"creator";
 const platformType:Observation["platformType"]=kind==="group"?"supergroup":kind;
 async function signed(n:number,delta:Partial<Observation>={}):Promise<Signed>{const report:Observation={source:pins[n].source,intentHash:expected,kind,assetId:i.assetId,ownerId:i.telegramId,ownerEvidence:evidence,platformType,capability:"fixture_eligible",observedAt:now,anchor:"b".repeat(64),...delta};return {report,signature:new Uint8Array(await crypto.subtle.sign("Ed25519",keys[n].privateKey,observationBytes(report)))}}
 const original=[await signed(0),await signed(1)];let reports=original,auth={actor:i.actor,session:i.session,telegramId:i.telegramId,identityRevision:i.identityRevision},t=now,calls=0,used=false;
 const ports={now:()=>t,authority:async()=>auth,read:async()=>reports,reserve:async(input:Intent,digest:string,observedAt:number)=>{calls++;assert(input.order===i.order&&input.kind===i.kind&&digest.length===64&&observedAt===now);if(used)return false;used=true;return true}};
 return {i,pins,ports,signed,original,run:(input=i)=>reviewTelegramFixture(input,pins,ports),replace:(r:Signed[])=>{reports=r},revoke:()=>{auth={...auth,identityRevision:"2"}},time:(n:number)=>{t=n},calls:()=>calls};
}
