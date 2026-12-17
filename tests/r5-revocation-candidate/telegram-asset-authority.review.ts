// REVIEW ONLY. Synthetic ownership evidence. No production integration, tokens,
// Telegram requests, payment, signatures requested from users or asset transfer.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
const positive=/^[1-9][0-9]{0,15}$/;
const negative=/^-[1-9][0-9]{0,15}$/;
const safeId=(s:string,sign:"positive"|"negative")=>typeof s==="string"&&(sign==="positive"?positive:negative).test(s)&&BigInt(s)>=-9007199254740991n&&BigInt(s)<=9007199254740991n;
export type Kind="native_gift"|"channel"|"group"|"bot";
export type Intent=Readonly<{kind:Kind;assetId:string;actor:string;session:string;telegramId:string;identityRevision:string;order:string;revision:string;action:"review_listing"|"review_delivery";nonce:string;issuedAt:number;expiresAt:number}>;
type Authority=Pick<Intent,"actor"|"session"|"telegramId"|"identityRevision">;
export type Observation=Readonly<{source:string;intentHash:string;kind:Kind;assetId:string;ownerId:string;ownerEvidence:"creator"|"native_gift_owner"|"botfather_owner"|"administrator"|"token_only"|"public_metadata";platformType:"channel"|"supergroup"|"native_gift"|"bot";capability:"fixture_eligible"|"unsupported";observedAt:number;anchor:string}>;
export type Signed={report:Observation;signature:Uint8Array};
type Pin=Readonly<{source:string;key:CryptoKey}>;
const bytes=(s:string)=>new TextEncoder().encode(s);
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes(s))),v=>v.toString(16).padStart(2,"0")).join("");
const revision=(s:string)=>typeof s==="string"&&/^[1-9][0-9]{0,18}$/.test(s)&&BigInt(s)<=9223372036854775807n;
function valid(i:Intent){
 const asset= i.kind==="channel"||i.kind==="group"?safeId(i.assetId,"negative"):i.kind==="bot"?safeId(i.assetId,"positive"):i.kind==="native_gift"&&typeof i.assetId==="string"&&/^[a-z0-9][a-z0-9_-]{0,127}$/.test(i.assetId);
 return asset&&[i.actor,i.session,i.order].every(x=>typeof x==="string"&&uuid.test(x))&&safeId(i.telegramId,"positive")&&revision(i.revision)&&revision(i.identityRevision)&&hex.test(i.nonce)&&
 (i.action==="review_listing"||i.action==="review_delivery")&&Number.isSafeInteger(i.issuedAt)&&Number.isSafeInteger(i.expiresAt)&&i.issuedAt>=0&&i.expiresAt>i.issuedAt&&i.expiresAt-i.issuedAt<=120;
}
export async function telegramFixtureIntentHash(i:Intent){
 if(!valid(i))throw Error("Invalid synthetic intent");
 return hash(JSON.stringify(["r5-telegram-asset-review-v1",i.kind,i.assetId,i.actor,i.session,i.telegramId,i.identityRevision,i.order,i.revision,i.action,i.nonce,i.issuedAt,i.expiresAt]));
}
export function observationBytes(r:Observation){return bytes(JSON.stringify(["r5-telegram-asset-observation-fixture-v1",r.source,r.intentHash,r.kind,r.assetId,r.ownerId,r.ownerEvidence,r.platformType,r.capability,r.observedAt,r.anchor]));}
const required={channel:["channel","creator"],group:["supergroup","creator"],native_gift:["native_gift","native_gift_owner"],bot:["bot","botfather_owner"]} as const;
type Ports={now:()=>number;authority:()=>Promise<Authority|null>;read:(i:Intent)=>Promise<readonly Signed[]>;reserve:(i:Intent,evidenceHash:string,observedAt:number)=>Promise<boolean>};
export async function reviewTelegramFixture(input:Intent,pins:readonly Pin[],ports:Ports){
 const i=Object.freeze({...input}),p=pins.map(x=>Object.freeze({...x}));
 const result=(accepted:boolean)=>({accepted,fixtureOnly:true,mayTransfer:false,maySign:false,mayBroadcast:false} as const);
 let last=i.issuedAt;
 const live=async()=>{
  const a=await ports.authority(),t=ports.now();
  if(!a||a.actor!==i.actor||a.session!==i.session||a.telegramId!==i.telegramId||a.identityRevision!==i.identityRevision||!Number.isSafeInteger(t)||t<last||t>=i.expiresAt)throw Error("Authority changed or expired");
  last=t;return t;
 };
 try{
  if(!valid(i)||p.length!==2||p[0].source===p[1].source||p.some(x=>!x.source||x.key.type!=="public"||x.key.algorithm.name!=="Ed25519"))return result(false);
  const keys=await Promise.all(p.map(x=>crypto.subtle.exportKey("raw",x.key)));
  if(new Uint8Array(keys[0]).every((v,n)=>v===new Uint8Array(keys[1])[n]))return result(false);
  const expected=await telegramFixtureIntentHash(i);
  await live();
  const observations=(await ports.read(i)).map(x=>({report:Object.freeze({...x.report}),signature:Uint8Array.from(x.signature)}));
  const t=await live(),[type,evidence]=required[i.kind];
  if(observations.length!==2||new Set(observations.map(x=>x.report.source)).size!==2)return result(false);
  for(const {report:r,signature} of observations){
   const pin=p.find(x=>x.source===r.source);
   if(!pin||signature.length!==64||r.intentHash!==expected||r.kind!==i.kind||r.assetId!==i.assetId||r.ownerId!==i.telegramId||
    r.platformType!==type||r.ownerEvidence!==evidence||r.capability!=="fixture_eligible"||!hex.test(r.anchor)||!Number.isSafeInteger(r.observedAt)||
    r.observedAt<i.issuedAt||r.observedAt>t||t-r.observedAt>=30||!await crypto.subtle.verify("Ed25519",pin.key,Uint8Array.from(signature),observationBytes(r)))return result(false);
  }
  if(observations[0].report.anchor!==observations[1].report.anchor)return result(false);
  const oldest=Math.min(...observations.map(x=>x.report.observedAt));
  const digest=await hash(JSON.stringify(observations.sort((a,b)=>a.report.source.localeCompare(b.report.source)).map(x=>[Array.from(observationBytes(x.report)),Array.from(x.signature)])));
  if(await live()-oldest>=30)return result(false);
  if(!await ports.reserve(i,digest,oldest))return result(false);
  await live();return result(true);
 }catch{return result(false)}
}
