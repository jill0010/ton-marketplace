// Single-key child process fixture. No sockets, network, arbitrary signing
// interface or accepted private-key material. The same OS uid is NOT a
// security boundary against a privileged coordinator. No production use.
import {generateKeyPairSync,sign,randomBytes} from "node:crypto";
import {lstatSync,fstatSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectR3Roster,r3RosterHash,inspectR3Request,inspectR3Observation,r3AttestationBytes} from "./channel-admission-r3-signer-boundary.mjs";
import {inspectChannelPolicy,challengeBytes,verifyTask,verifySource,responseBytes} from "./channel-admission-r3-authenticated-channel.mjs";
import {reserveR3SignerTask,persistR3SignerResponse} from "./channel-admission-r3-global-ledger.mjs";
const need=(v,m)=>{if(!v)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000);
function dir(path){need(isAbsolute(path),"absolute dir");const s=lstatSync(path);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private dir")}
function read(path){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=65536,"private bounded file");const b=readFileSync(fd);need(b.length===s.size&&fstatSync(fd).size===s.size,"changed file");return JSON.parse(b.toString("utf8"))}finally{closeSync(fd)}
}
function claim(path,value){
 const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd)}finally{closeSync(fd)}
 const d=openSync(journal,"r");try{fsyncSync(d)}finally{closeSync(d)}
}
const [root,indexText,sourceId,ledgerDirectory]=process.argv.slice(2);
const index=Number(indexText),journal=join(root??"","claims");
need(typeof process.send==="function"&&process.argv.length===6&&["0","1","2"].includes(indexText)&&/^[a-z][a-z0-9_-]{2,39}$/.test(sourceId??""),"fixture IPC only");
dir(root);dir(journal);dir(ledgerDirectory);
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const validator={index,sourceId,publicKey:publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex")};
process.send({kind:"ready",validator});
// Only one pending challenge. Invalid completion consumes the in-memory
// challenge. Persistent job/review/observation claims precede all output.
let pending=null;
function local(request){
 const policy=read(join(root,"policy.json")),p=inspectChannelPolicy(policy);
 const job=read(join(root,"job.json")),requestHash=inspectR3Request(request,now());
 need(Object.keys(job).sort().join(",")==="request,roster,status"&&job.status==="consumed_fixture_review"&&inspectR3Request(job.request,now())===requestHash,"job mismatch");
 need(request.rosterHash===r3RosterHash(job.roster)&&request.rosterHash===r3RosterHash(p.roster)&&JSON.stringify(p.roster[index])===JSON.stringify(validator),"local roster");
 return {policy,policyHash:p.policyHash,requestHash};
}
process.on("message",m=>{
 try{
  if(m?.op==="begin"){
   need(Object.keys(m).sort().join(",")==="op,request"&&pending===null,"one pending challenge");
   const request=m.request,{policy,policyHash,requestHash}=local(request),issuedAt=now();
   const challenge={index,policyHash,requestHash,nonce:randomBytes(32).toString("hex"),issuedAt,expiresAt:Math.min(issuedAt+15,request.expiresAt)};
   const signature=sign(null,challengeBytes({policy,request,challenge,now:now()}),privateKey).toString("hex");
   const challengePacket={challenge,signature};pending={request,requestHash,policyHash,challengePacket};
   process.send({kind:"challenge",challengePacket});return;
  }
  const saved=pending;pending=null;
  need(saved&&m?.op==="complete"&&Object.keys(m).sort().join(",")==="op,request,taskSignature","completion only");
  const request=m.request,{policy,policyHash,requestHash}=local(request),challengePacket=saved.challengePacket,taskSignature=m.taskSignature;
  need(requestHash===saved.requestHash&&policyHash===saved.policyHash,"pending binding");
  const t=verifyTask({policy,request,challengePacket,taskSignature,now:now()});
  const sourcePacket=read(join(root,"signed-observation.json"));
  const sourceHash=verifySource({policy,request,challengePacket,taskSignature,sourcePacket,now:now()});
  const observation=sourcePacket.observation,observationHash=inspectR3Observation({observation,request,validator,now:now()});
  const input={challengePacket,taskSignature,sourcePacket};
  const reserved=reserveR3SignerTask({directory:ledgerDirectory,policy,request,input,now:now()});
  need(reserved.classification==="reserved_fixture_task","shared task blocked");
  const record={requestHash,observationHash,sourceHash,taskHash:t,reviewId:request.reviewId,jobId:request.jobId,index,nonce:challengePacket.challenge.nonce,reservationHash:reserved.reservationHash};
  claim(join(journal,"review-"+request.reviewId+".json"),record);
  claim(join(journal,"job-"+request.jobId+".json"),record);
  claim(join(journal,"observation-"+observation.observationId+".json"),record);
  claim(join(journal,"nonce-"+challengePacket.challenge.nonce+".json"),record);
  const b=r3AttestationBytes({request,observation,validator,now:now()}),packet={...validator,requestHash,observation,signature:sign(null,b,privateKey).toString("hex")};
  const responseSignature=sign(null,responseBytes({policy,request,challengePacket,taskSignature,sourcePacket,packet,now:now()}),privateKey).toString("hex");
  const exchange={challengePacket,taskSignature,sourcePacket,packet,responseSignature};
  const stored=persistR3SignerResponse({directory:ledgerDirectory,policy,reservationHash:reserved.reservationHash,exchange,now:now()});
  need(stored.classification==="persisted_fixture_response","shared response blocked");
  process.send({kind:"review",exchange});
 }catch{process.send({kind:"quarantined"})}
});
process.on("disconnect",()=>process.exit(0));
