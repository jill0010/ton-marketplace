// REVIEW ONLY: synthetic keys and observation adapters; no live network or production route.
import {verifyListingFixtureProof} from "./listing-proof.review.ts";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const addr=/^0:[0-9a-f]{64}$/,hex=/^[0-9a-f]{64}$/;
const kinds=["username","phone_number","gift"] as const;
type Kind=typeof kinds[number];
export type ListingIntent=Readonly<{actor:string;session:string;request:string;proofId:string;observationId:string;wallet:string;network:-239;kind:Kind;item:string;collection:string;index:string;termsHash:string;nonce:string;issuedAt:number;expiresAt:number}>;
export type ObserverReport=Readonly<{source:string;intentHash:string;network:-239;kind:Kind;item:string;collection:string;index:string;owner:string;walletKey:string;walletCodeHash:string;itemCodeHash:string;blockHash:string;observedAt:number;active:true;initialized:true}>;
export type SignedReport={report:ObserverReport;signature:Uint8Array};
export type ObserverPin=Readonly<{source:string;key:CryptoKey}>;
export type FixturePolicy=Readonly<{kind:Kind;collection:string;itemCodeHash:string}>;
const bytes=(s:string)=>new TextEncoder().encode(s);
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes(s))),v=>v.toString(16).padStart(2,"0")).join("");
function validIntent(i:ListingIntent){
 return [i.actor,i.session,i.request,i.proofId,i.observationId].every(x=>typeof x==="string"&&uuid.test(x))&&
 i.network===-239&&kinds.includes(i.kind)&&[i.wallet,i.item,i.collection].every(x=>typeof x==="string"&&addr.test(x))&&
 typeof i.index==="string"&&/^(0|[1-9][0-9]{0,77})$/.test(i.index)&&BigInt(i.index)<(1n<<256n)&&
 [i.termsHash,i.nonce].every(x=>typeof x==="string"&&hex.test(x))&&Number.isSafeInteger(i.issuedAt)&&Number.isSafeInteger(i.expiresAt)&&i.issuedAt>=0&&i.expiresAt>i.issuedAt&&i.expiresAt-i.issuedAt<=120;
}
export async function listingFixturePayload(i:ListingIntent){
 if(!validIntent(i))throw Error("Invalid intent");
 return "r5-listing-fixture-v1:"+await digest(JSON.stringify(["r5-listing-fixture-v1",i.actor,i.session,i.request,i.proofId,i.observationId,i.network,i.wallet,i.kind,i.item,i.collection,i.index,i.termsHash,i.nonce,i.issuedAt,i.expiresAt]));
}
// Fixed field order and domain separation; do not sign arbitrary JSON objects.
export function reportBytes(r:ObserverReport){
 return bytes(JSON.stringify(["r5-listing-observation-fixture-v1",r.source,r.intentHash,r.network,r.kind,r.item,r.collection,r.index,r.owner,r.walletKey,r.walletCodeHash,r.itemCodeHash,r.blockHash,r.observedAt,r.active,r.initialized]));
}
function stableFields(r:ObserverReport){return JSON.stringify([r.intentHash,r.network,r.kind,r.item,r.collection,r.index,r.owner,r.walletKey,r.walletCodeHash,r.itemCodeHash,r.blockHash,r.active,r.initialized])}
type Ports={readAuthority:()=>Promise<{actor:string;session:string}|null>;readReports:(i:ListingIntent)=>Promise<readonly SignedReport[]>;now:()=>number;admit:(rows:Readonly<{proof:Readonly<Record<string,unknown>>;observation:Readonly<Record<string,unknown>>}>)=>Promise<boolean>};
export async function reviewListingEvidence(intent:ListingIntent,body:Record<string,unknown>,pins:readonly ObserverPin[],policy:readonly FixturePolicy[],ports:Ports){
 // Only trusted fixture callers supply the pins, policy, authority and SQL port.
 // Not an HTTP API. No unsigned observation fields from the client.
 const i=Object.freeze({...intent});
 const trustedPins=pins.map(p=>Object.freeze({...p}));
 const policies=policy.map(p=>Object.freeze({...p}));
 let last=i.issuedAt;
 const clock=()=>{const t=ports.now();if(!Number.isSafeInteger(t)||t<last||t>=i.expiresAt)throw Error("Expired intent or clock rollback");last=t;return t};
 const current=async()=>{const a=await ports.readAuthority();if(!a||a.actor!==i.actor||a.session!==i.session)throw Error("Authority changed");return clock()};
 try{
  const immutableBody=structuredClone(body);
  if(!validIntent(i)||trustedPins.length!==2||trustedPins[0].source===trustedPins[1].source||trustedPins.some(p=>!p.source||p.key.type!=="public"||p.key.algorithm.name!=="Ed25519"))throw Error("Invalid trust configuration");
  const keyBytes=await Promise.all(trustedPins.map(p=>crypto.subtle.exportKey("raw",p.key)));
  if(new Uint8Array(keyBytes[0]).every((b,n)=>b===new Uint8Array(keyBytes[1])[n]))throw Error("Observer key reuse");
  const expected=await listingFixturePayload(i),initial=await current();
  const p=await verifyListingFixtureProof(immutableBody,initial,expected);
  if(p.wallet!==i.wallet||p.timestamp<i.issuedAt)throw Error("Proof scope mismatch");
  const verifiedAt=await current();
  const reports=(await ports.readReports(i)).map(v=>({report:Object.freeze({...v.report}),signature:Uint8Array.from(v.signature)}));
  if(reports.length!==2||new Set(reports.map(x=>x.report.source)).size!==2)throw Error("Two observations required");
  const t=await current();
  for(const {report:r,signature} of reports){
   const pin=trustedPins.find(p=>p.source===r.source);
   if(!pin||signature.length!==64||r.intentHash!==expected.slice("r5-listing-fixture-v1:".length)||
   r.network!==i.network||r.kind!==i.kind||r.item!==i.item||r.collection!==i.collection||r.index!==i.index||r.owner!==i.wallet||
   r.walletKey!==p.publicKey||r.walletCodeHash!==p.walletCodeHash||r.active!==true||r.initialized!==true||
   !hex.test(r.itemCodeHash)||!hex.test(r.blockHash)||!Number.isSafeInteger(r.observedAt)||r.observedAt<verifiedAt||r.observedAt>t||t-r.observedAt>=30||
   !policies.some(x=>x.kind===r.kind&&x.collection===r.collection&&x.itemCodeHash===r.itemCodeHash)||
   !await crypto.subtle.verify("Ed25519",pin.key,Uint8Array.from(signature),reportBytes(r)))throw Error("Observation denied");
  }
  if(stableFields(reports[0].report)!==stableFields(reports[1].report))throw Error("Observers disagree");
  const observedAt=Math.min(...reports.map(r=>r.report.observedAt));
  const evidenceHash=await digest(JSON.stringify(reports.sort((a,b)=>a.report.source.localeCompare(b.report.source)).map(r=>[Array.from(reportBytes(r.report)),Array.from(r.signature)])));
  const final=await current();
  if(final-observedAt>=30||final<observedAt||final-verifiedAt>=120)throw Error("Evidence expired");
  const iso=(n:number)=>new Date(n*1000).toISOString();
  const rows=Object.freeze({proof:Object.freeze({id:i.proofId,request_id:i.request,actor:i.actor,session_id:i.session,network:i.network,wallet:i.wallet,kind:i.kind,item:i.item,collection:i.collection,item_index:i.index,terms_hash:i.termsHash,verified_at:iso(verifiedAt),expires_at:iso(i.expiresAt)}),
   observation:Object.freeze({id:i.observationId,proof_id:i.proofId,network:i.network,owner_wallet:i.wallet,kind:i.kind,item:i.item,collection:i.collection,item_index:i.index,observed_at:iso(observedAt),evidence_hash:evidenceHash,collection_verified:true,ownership_verified:true})});
  // The port must recheck native session and consume/reserve atomically in SQL.
  // Never retry an ambiguous outcome; no signing/broadcast payload returned.
  if(!await ports.admit(rows))throw Error("Admission denied");
  await current();
  return {accepted:true,fixtureOnly:true,maySign:false,mayBroadcast:false} as const;
 }catch{return {accepted:false,fixtureOnly:true,maySign:false,mayBroadcast:false} as const}
}
