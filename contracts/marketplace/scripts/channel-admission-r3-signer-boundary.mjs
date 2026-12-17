// R3 A: domain-separated ephemeral review attestations ONLY.
// Neither contract statement nor TON payment body nor real signing key.
import {createHash,createPublicKey,verify} from "node:crypto";
const need=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const uid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&!/^0+$/.test(x.replaceAll("-",""));
const source=x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x);
const exact=(x,keys)=>{need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...keys].sort().join(","),"unexpected fields")};
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const r3Flags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,maySign:false,mayBroadcast:false,mayMarkPaid:false,paymentConfirmed:false,realOrderCreated:false,mayNotifyDelivery:false,refundAuthorized:false,realPaymentEnabled:false,realTradeEnabled:false,productionVerified:false,independentLiveSignerEvidenceVerified:false,independentLiveKeyCustodyVerified:false,independentLiveEvidenceVerified:false});
export function inspectR3Roster(roster){
 need(Array.isArray(roster)&&roster.length===3,"exact three validators");
 const sorted=[...roster].sort((a,b)=>a.index-b.index);
 for(let i=0;i<3;i++){const v=sorted[i];exact(v,["index","sourceId","publicKey"]);need(v.index===i&&source(v.sourceId)&&hex(v.publicKey),"validator identity")}
 for(const key of ["sourceId","publicKey"])need(new Set(sorted.map(x=>x[key])).size===3,"duplicate validator");
 return sorted.map(v=>({index:v.index,sourceId:v.sourceId,publicKey:v.publicKey}));
}
export function r3RosterHash(roster){return digest(["freegment:r3:fixture-roster:v1",...inspectR3Roster(roster).map(v=>[v.index,v.sourceId,v.publicKey])])}
const requestKeys=["fixtureOnly","networkGlobalId","purpose","reviewId","jobId","assetCommitment","anchorHash","stateHash","quoteHash","rosterHash","issuedAt","expiresAt"];
export function inspectR3Request(r,now){
 exact(r,requestKeys);
 need(r.fixtureOnly===true&&r.networkGlobalId===-3&&r.purpose==="isolated_review_attestation"&&uid(r.reviewId)&&uid(r.jobId)&&r.reviewId!==r.jobId&&["assetCommitment","anchorHash","stateHash","quoteHash","rosterHash"].every(k=>hex(r[k])),"request binding");
 need(Number.isSafeInteger(now)&&Number.isSafeInteger(r.issuedAt)&&Number.isSafeInteger(r.expiresAt)&&r.issuedAt<=now&&now<r.expiresAt&&r.issuedAt>0&&r.expiresAt-r.issuedAt<=60,"request freshness");
 return digest(["freegment:r3:fixture-job:v1",...requestKeys.map(k=>r[k])]);
}
const obsKeys=["fixtureOnly","networkGlobalId","sourceId","observationId","requestHash","assetCommitment","anchorHash","stateHash","quoteHash","observedAt","eligibility","chainStatus"];
export function inspectR3Observation({observation:o,request:r,validator:v,now}){
 const requestHash=inspectR3Request(r,now);exact(o,obsKeys);
 need(o.fixtureOnly===true&&o.networkGlobalId===-3&&o.sourceId===v.sourceId&&uid(o.observationId)&&o.requestHash===requestHash&&["assetCommitment","anchorHash","stateHash","quoteHash"].every(k=>o[k]===r[k]),"source or evidence binding");
 need(Number.isSafeInteger(o.observedAt)&&o.observedAt>=r.issuedAt&&o.observedAt<=now&&now-o.observedAt<=15&&o.eligibility==="fixture_eligible"&&o.chainStatus==="fixture_unfunded","evidence rejected");
 return digest(["freegment:r3:fixture-observation:v1",...obsKeys.map(k=>o[k])]);
}
export function r3AttestationBytes({request,observation,validator,now}){
 const requestHash=inspectR3Request(request,now),observationHash=inspectR3Observation({observation,request,validator,now});
 return Buffer.from(JSON.stringify(["freegment:r3:NON_EXECUTABLE_REVIEW_ATTESTATION:v1",-3,requestHash,validator.index,validator.sourceId,validator.publicKey,observationHash,observation.observationId,observation.observedAt]));
}
export function verifyR3FixtureQuorum({roster,request,packets,now=Math.floor(Date.now()/1000)}={}){
 try{
  const validators=inspectR3Roster(roster),requestHash=inspectR3Request(request,now);
  need(request.rosterHash===r3RosterHash(validators)&&Array.isArray(packets)&&packets.length===3,"quorum binding");
  const seen=new Set(),observations=new Set(),digests=[],times=[];
  for(const p of packets){
   exact(p,["index","sourceId","publicKey","requestHash","observation","signature"]);
   const v=validators[p.index];need(v&&p.sourceId===v.sourceId&&p.publicKey===v.publicKey&&p.requestHash===requestHash&&!seen.has(p.index)&&typeof p.signature==="string"&&/^[0-9a-f]{128}$/.test(p.signature),"packet binding");
   const b=r3AttestationBytes({request,observation:p.observation,validator:v,now}),key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+v.publicKey,"hex"),type:"spki",format:"der"});
   need(!observations.has(p.observation.observationId)&&verify(null,b,key,Buffer.from(p.signature,"hex")),"duplicate observation or signature mismatch");
   seen.add(p.index);observations.add(p.observation.observationId);times.push(p.observation.observedAt);digests.push([p.index,digest([b.toString("hex"),p.signature])]);
  }
  need(Math.max(...times)-Math.min(...times)<=10,"observation skew");
  return Object.freeze({classification:"r3_fixture_quorum_review_only",requestHash,quorumHash:digest(["freegment:r3:fixture-quorum:v1",requestHash,...digests.sort((a,b)=>a[0]-b[0])]),fixtureQuorumMatched:true,decision:"NO_GO",...r3Flags});
 }catch{return Object.freeze({classification:"quarantined_r3_quorum",decision:"NO_GO",...r3Flags})}
}
