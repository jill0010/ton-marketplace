// R3 B: application-layer mutual authentication for fixture IPC only.
// Keys are pinned by a local fixture policy, not discovered from messages.
// No encryption, real network transport, production signing or chain authority.
import {createHash,createPublicKey,verify} from "node:crypto";
import {inspectR3Roster,r3RosterHash,inspectR3Request,inspectR3Observation,r3AttestationBytes,verifyR3FixtureQuorum,r3Flags} from "./channel-admission-r3-signer-boundary.mjs";
const need=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const sig=x=>typeof x==="string"&&/^[0-9a-f]{128}$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const bytes=(domain,...x)=>Buffer.from(JSON.stringify(["freegment:r3:NON_EXECUTABLE:"+domain+":v1",-3,...x]));
const hash=b=>createHash("sha256").update(b).digest("hex");
function check(key,b,s){need(hex(key)&&sig(s)&&verify(null,b,createPublicKey({key:Buffer.from("302a300506032b6570032100"+key,"hex"),format:"der",type:"spki"}),Buffer.from(s,"hex")),"authentication signature")}
export function inspectChannelPolicy(p){
 exact(p,["fixtureOnly","networkGlobalId","coordinatorKey","roster","sources"]);
 need(p.fixtureOnly===true&&p.networkGlobalId===-3&&hex(p.coordinatorKey),"fixture policy");
 const roster=inspectR3Roster(p.roster);
 need(Array.isArray(p.sources)&&p.sources.length===3,"source roster");
 const sources=[...p.sources].sort((a,b)=>a.index-b.index);
 for(let i=0;i<3;i++){const s=sources[i];exact(s,["index","sourceId","publicKey"]);need(s.index===i&&s.sourceId===roster[i].sourceId&&hex(s.publicKey),"source identity")}
 need(new Set([p.coordinatorKey,...roster.map(v=>v.publicKey),...sources.map(v=>v.publicKey)]).size===7,"key roles overlap");
 const policyHash=hash(bytes("policy",p.coordinatorKey,r3RosterHash(roster),sources.map(s=>[s.index,s.sourceId,s.publicKey])));
 return {policyHash,roster,sources,coordinatorKey:p.coordinatorKey};
}
export function challengeBytes({policy,request,challenge:c,now}){
 const p=inspectChannelPolicy(policy),requestHash=inspectR3Request(request,now);
 exact(c,["index","policyHash","requestHash","nonce","issuedAt","expiresAt"]);
 need(p.roster[c.index]&&Number.isInteger(c.index)&&request.rosterHash===r3RosterHash(p.roster)&&c.policyHash===p.policyHash&&c.requestHash===requestHash&&hex(c.nonce),"challenge identity");
 need(Number.isSafeInteger(c.issuedAt)&&Number.isSafeInteger(c.expiresAt)&&c.issuedAt>=request.issuedAt&&c.issuedAt<=now&&now<c.expiresAt&&c.expiresAt<=request.expiresAt&&c.expiresAt-c.issuedAt<=15,"challenge freshness");
 return bytes("signer-challenge",c.index,c.policyHash,c.requestHash,c.nonce,c.issuedAt,c.expiresAt);
}
export function verifyChallenge({policy,request,challengePacket,now}){
 exact(challengePacket,["challenge","signature"]);
 const c=challengePacket.challenge,p=inspectChannelPolicy(policy),b=challengeBytes({policy,request,challenge:c,now});
 check(p.roster[c.index].publicKey,b,challengePacket.signature);
 return hash(bytes("signed-challenge",hash(b),challengePacket.signature));
}
export function taskBytes({policy,request,challengePacket,now}){
 const h=verifyChallenge({policy,request,challengePacket,now}),p=inspectChannelPolicy(policy);
 return bytes("coordinator-task",p.policyHash,h,challengePacket.challenge.index,inspectR3Request(request,now));
}
export function verifyTask({policy,request,challengePacket,taskSignature,now}){
 const b=taskBytes({policy,request,challengePacket,now});
 check(inspectChannelPolicy(policy).coordinatorKey,b,taskSignature);
 return hash(bytes("signed-task",hash(b),taskSignature));
}
export function sourceBytes({policy,request,challengePacket,taskSignature,observation,now}){
 const p=inspectChannelPolicy(policy),i=challengePacket.challenge.index,t=verifyTask({policy,request,challengePacket,taskSignature,now});
 const observationHash=inspectR3Observation({observation,request,validator:p.roster[i],now});
 need(observation.observedAt>=challengePacket.challenge.issuedAt,"observation predates challenge");
 return bytes("independent-source",p.policyHash,i,p.sources[i].sourceId,p.sources[i].publicKey,t,observationHash);
}
export function verifySource({policy,request,challengePacket,taskSignature,sourcePacket,now}){
 exact(sourcePacket,["observation","signature"]);
 const b=sourceBytes({policy,request,challengePacket,taskSignature,observation:sourcePacket.observation,now}),p=inspectChannelPolicy(policy);
 check(p.sources[challengePacket.challenge.index].publicKey,b,sourcePacket.signature);
 return hash(bytes("signed-source",hash(b),sourcePacket.signature));
}
export function responseBytes({policy,request,challengePacket,taskSignature,sourcePacket,packet,now}){
 const p=inspectChannelPolicy(policy),i=challengePacket.challenge.index,t=verifyTask({policy,request,challengePacket,taskSignature,now}),s=verifySource({policy,request,challengePacket,taskSignature,sourcePacket,now});
 exact(packet,["index","sourceId","publicKey","requestHash","observation","signature"]);
 const v=p.roster[i];
 need(packet.index===i&&packet.sourceId===v.sourceId&&packet.publicKey===v.publicKey&&packet.requestHash===inspectR3Request(request,now),"response identity");
 const a=r3AttestationBytes({request,observation:packet.observation,validator:v,now});
 need(inspectR3Observation({observation:packet.observation,request,validator:v,now})===inspectR3Observation({observation:sourcePacket.observation,request,validator:v,now}),"response evidence changed");
 check(v.publicKey,a,packet.signature);
 return bytes("signer-response",p.policyHash,t,s,hash(a),packet.signature);
}
export function verifyAuthenticatedQuorum({policy,request,exchanges,now}={}){
 try{
  const p=inspectChannelPolicy(policy);
  need(Array.isArray(exchanges)&&exchanges.length===3,"three exchanges");
  const seen=new Set(),nonces=new Set(),records=[],packets=[];
  for(const x of exchanges){
   exact(x,["challengePacket","taskSignature","sourcePacket","packet","responseSignature"]);
   const c=x.challengePacket.challenge;need(!seen.has(c.index)&&!nonces.has(c.nonce),"duplicate challenge");
   const b=responseBytes({policy,request,...x,now});
   check(p.roster[c.index].publicKey,b,x.responseSignature);
   seen.add(c.index);nonces.add(c.nonce);records.push([c.index,hash(bytes("signed-response",hash(b),x.responseSignature))]);packets.push(x.packet);
  }
  const q=verifyR3FixtureQuorum({roster:p.roster,request,packets,now});
  need(q.classification==="r3_fixture_quorum_review_only","base quorum");
  return Object.freeze({classification:"r3_authenticated_fixture_review_only",policyHash:p.policyHash,requestHash:q.requestHash,quorumHash:q.quorumHash,transcriptHash:hash(bytes("authenticated-quorum",p.policyHash,q.requestHash,q.quorumHash,records.sort((a,b)=>a[0]-b[0]))),fixtureMutualAuthenticationMatched:true,fixtureSourceSignaturesMatched:true,productionTransportVerified:false,decision:"NO_GO",...r3Flags});
 }catch{return Object.freeze({classification:"quarantined_r3_channel",productionTransportVerified:false,decision:"NO_GO",...r3Flags})}
}
