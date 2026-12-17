// Single-key child process fixture. No sockets, network, arbitrary signing
// interface or accepted private-key material. The same OS uid is NOT a
// security boundary against a privileged coordinator. No production use.
import {generateKeyPairSync,sign} from "node:crypto";
import {lstatSync,fstatSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectR3Roster,r3RosterHash,inspectR3Request,inspectR3Observation,r3AttestationBytes} from "./channel-admission-r3-signer-boundary.mjs";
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
const [root,indexText,sourceId]=process.argv.slice(2);
const index=Number(indexText),journal=join(root??"","claims");
need(typeof process.send==="function"&&process.argv.length===5&&["0","1","2"].includes(indexText)&&/^[a-z][a-z0-9_-]{2,39}$/.test(sourceId??""),"fixture IPC only");
dir(root);dir(journal);
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const validator={index,sourceId,publicKey:publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex")};
process.send({kind:"ready",validator});
process.on("message",m=>{
 try{
  need(m&&Object.keys(m).sort().join(",")==="op,request"&&m.op==="review","only review operation");
  const request=m.request,requestHash=inspectR3Request(request,now());
  // Caller provides only request, never evidence, bytes or key. Each
  // subprocess obtains its own fixture job/roster and observation locally.
  const job=read(join(root,"job.json")),obs=read(join(root,"observation.json"));
  need(Object.keys(job).sort().join(",")==="request,roster,status"&&job.status==="consumed_fixture_review"&&inspectR3Request(job.request,now())===requestHash,"job mismatch");
  const roster=inspectR3Roster(job.roster);
  need(r3RosterHash(roster)===request.rosterHash&&JSON.stringify(roster[index])===JSON.stringify(validator),"roster mismatch");
  const observationHash=inspectR3Observation({observation:obs,request,validator,now:now()});
  // Sticky claims before signature computation. Partial/uncertain claims
  // never auto-removed. Both review and job identity consumed per worker.
  const record={requestHash,observationHash,reviewId:request.reviewId,jobId:request.jobId,index};
  claim(join(journal,"review-"+request.reviewId+".json"),record);
  claim(join(journal,"job-"+request.jobId+".json"),record);
  claim(join(journal,"observation-"+obs.observationId+".json"),record);
  const b=r3AttestationBytes({request,observation:obs,validator,now:now()});
  const signature=sign(null,b,privateKey).toString("hex");
  process.send({kind:"review",packet:{...validator,requestHash,observation:obs,signature}});
 }catch{process.send({kind:"quarantined"})}
});
process.on("disconnect",()=>process.exit(0));
