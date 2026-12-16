// P3.3 independent review protocol, offline fixtures ONLY.
// No real source clients, production signer keys, network or wallet transport.
import {createHash,createPublicKey,verify} from "node:crypto";
import {openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {join} from "node:path";
import {beginCell} from "@ton/core";
import {prepareAdmissionPaymentReview,assembleAdmissionPaymentReview} from "./channel-admission-payment-review.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const require=(ok,msg)=>{if(!ok)throw Error(msg)};
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x.replaceAll("-","")!=="0".repeat(32);
const sourceName=x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x);
function canonical(x){
 if(x===null||typeof x==="string"||typeof x==="boolean")return JSON.stringify(x);
 if(Number.isSafeInteger(x))return JSON.stringify(x);
 if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
 require(x&&typeof x==="object"&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null),"Noncanonical review data");
 return "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical(x[k])).join(",")+"}";
}
const digest=x=>createHash("sha256").update(canonical(x)).digest("hex");
const cellHash=x=>x.hash().toString("hex");
const spki="302a300506032b6570032100";
const testSeeds=["1","2","3"].map(x=>x.repeat(64));
function validateConfig(config,index){
 require(config?.fixtureOnly===true&&Array.isArray(config.sourceIds)&&config.sourceIds.length===3&&config.sourceIds.every(sourceName)&&new Set(config.sourceIds).size===3,"Three separately configured fixture sources required");
 require(Number.isInteger(index)&&index>=0&&index<=2,"Invalid signer index");
 require(config.policy?.networkGlobalId===-3&&config.policy.mayBroadcast===false&&config.policy.mayDeploy===false,"Offline candidate only");
}
export function independentReviewRequest(input,anchorHash){
 require(hash(anchorHash),"Missing pinned chain anchor");
 const p=prepareAdmissionPaymentReview(input);
 return Object.freeze({networkGlobalId:-3,reviewId:p.report.reviewId,reviewHash:digest(input.review),quoteHash:p.report.quoteHash,termsHash:p.report.termsHash,anchorHash,payUntil:p.report.payUntil});
}
function fresh(x,now){return Number.isSafeInteger(x)&&x<=now&&x>=now-10}
function inspect(config,index,request,evidence,now){
 validateConfig(config,index);
 require(Number.isSafeInteger(now)&&now>0&&request?.networkGlobalId===-3&&uuid(request.reviewId)&&hash(request.anchorHash),"Invalid request");
 require(evidence?.sourceId===config.sourceIds[index]&&uuid(evidence.observationId)&&fresh(evidence.checkedAt,now),"Missing or stale source evidence");
 const input={review:evidence.review,registryRecords:evidence.registryRecords,chain:evidence.chain,policy:config.policy,code:config.code,namespaceKey:config.namespaceKey,recipientKey:config.recipientKey,now};
 const expected=independentReviewRequest(input,request.anchorHash);
 require(canonical(expected)===canonical(request),"Review or quote changed");
 const s=input.review.snapshot;
 // Source must independently retrieve current eligibility snapshot. These are
 // fixtures, not proofs of identity, ownership or chain finality.
 require(evidence.currentSnapshot&&canonical(evidence.currentSnapshot)===canonical(s),"Current eligibility changed");
 const t=evidence.telegram;
 require(t&&fresh(t.checkedAt,now)&&t.chatId===s.chat_id&&t.chatType===s.chat_type&&t.username===s.username&&t.namedChatId===s.chat_id&&t.sellerId===s.seller_id&&t.sellerStatus==="creator"&&t.botId===config.botId&&t.botStatus==="administrator"&&t.recipientId===s.recipient_id&&t.recipientUsername===s.recipient_username,"Telegram review rejected");
 require(input.chain.anchorHash===request.anchorHash&&hash(input.chain.accountBlockHash)&&fresh(input.chain.checkedAt,now),"Chain observation differs or is stale");
 const prepared=prepareAdmissionPaymentReview(input);
 const evidenceHash=digest(evidence);
 const audit=beginCell().storeUint(0x43415331,32).storeUint(index,8).storeBuffer(Buffer.from(digest(request),"hex")).storeBuffer(Buffer.from(evidenceHash,"hex")).endCell();
 return {input,prepared,audit,evidenceHash};
}
// Durable local fixture journal: one claim per review ID and signer index.
// Exclusive creation prevents competing writes. A crash leaves the claim
// quarantined; do not delete/retry automatically. Not a distributed DB lock.
function claim(directory,request,index,evidenceHash){
 require(typeof directory==="string"&&directory.length>0&&uuid(request.reviewId),"Invalid journal");
 const path=join(directory,request.reviewId+"-"+index+".json");
 const fd=openSync(path,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify({reviewId:request.reviewId,index,quoteHash:request.quoteHash,evidenceHash})+"\n");fsyncSync(fd)}finally{closeSync(fd)}
 const dir=openSync(directory,"r");
 try{fsyncSync(dir)}finally{closeSync(dir)}
}
export async function runIndependentFixtureSigner({config,index,request,readEvidence,journalDirectory,nowSeconds}){
 validateConfig(config,index);
 require(typeof readEvidence==="function"&&typeof nowSeconds==="function","Independent reader and clock required");
 // Pass only lookup identifiers, not a coordinator-supplied evidence object.
 const evidence=await readEvidence(Object.freeze({reviewId:request.reviewId,anchorHash:request.anchorHash}));
 const now=nowSeconds();
 const result=inspect(config,index,request,evidence,now);
 // Sign only the fixed publicly known fixture key for this index. No arbitrary
 // secret parameter or environment key is accepted by this module.
 const quotePacket=signApprovedStatement(result.prepared.quote,request.quoteHash,index,testSeeds[index]);
 require(quotePacket.publicKey===config.policy.validators[index],"Fixture key mismatch");
 const auditPacket=signApprovedStatement(result.audit,cellHash(result.audit),index,testSeeds[index]);
 // Neither packet is released until the exclusive durable claim succeeds.
 claim(journalDirectory,request,index,result.evidenceHash);
 return {index,evidence,quotePacket,auditPacket,maySign:false,mayBroadcast:false,paymentEnabled:false};
}
function checkAudit(packet,index,key,audit){
 require(packet?.index===index&&packet.publicKey===key&&packet.statementHash===cellHash(audit)&&typeof packet.signature==="string"&&/^[a-f0-9]{128}$/.test(packet.signature),"Audit signature binding mismatch");
 const pk=createPublicKey({key:Buffer.from(spki+key,"hex"),format:"der",type:"spki"});
 require(verify(null,audit.hash(),pk,Buffer.from(packet.signature,"hex")),"Invalid audit signature");
}
export function assembleIndependentFixtureQuorum({config,request,submissions,now}){
 require(Array.isArray(submissions)&&submissions.length===3,"Exactly three independent fixture submissions required");
 const indices=new Set(),observations=new Set(),packets=[];
 let first,accountBlock;
 for(const x of submissions){
  const index=x?.index;
  validateConfig(config,index);
  require(!indices.has(index)&&x.maySign===false&&x.mayBroadcast===false&&x.paymentEnabled===false,"Duplicate or enabled submission");
  const result=inspect(config,index,request,x.evidence,now);
  require(!observations.has(x.evidence.observationId),"Reused observation");
  require(accountBlock===undefined||accountBlock===x.evidence.chain.accountBlockHash,"Conflicting account block");
  accountBlock=x.evidence.chain.accountBlockHash;
  checkAudit(x.auditPacket,index,config.policy.validators[index],result.audit);
  require(x.quotePacket?.index===index,"Quote signer index mismatch");
  indices.add(index);observations.add(x.evidence.observationId);packets.push(x.quotePacket);first??=result;
 }
 const assembled=assembleAdmissionPaymentReview(first.input,first.prepared,packets);
 return {body:assembled.body,report:Object.freeze({...assembled.report,fixtureAuditQuorumVerified:true,independentEvidenceVerified:false,productionReady:false})};
}

// Bound fixture path: DB job reader must return the exact immutable request and
// snapshot from its atomically consumed review. No client-provided job authority.
function requireBoundJob(job,request,evidence,now){
 require(job?.review_id===request.reviewId&&canonical(job.request)===canonical(request)&&job.payment_enabled===false&&job.may_sign===false&&job.may_broadcast===false,"Signing job mismatch");
 require(canonical(job.snapshot)===canonical(evidence.review.snapshot),"Job snapshot mismatch");
 const consumed=Date.parse(job.consumed_at),expires=Date.parse(job.expires_at);
 require(Number.isFinite(consumed)&&consumed>=Date.parse(evidence.review.createdAt)&&consumed<=now*1000&&expires===request.payUntil*1000&&now*1000<expires,"Job expired or invalid consumption");
}
export async function runBoundFixtureSigner(args){
 const {request,index,readJob,claimJob,readEvidence,nowSeconds}=args;
 require(typeof readJob==="function"&&typeof claimJob==="function","Durable job interfaces required");
 const job=await readJob(request.reviewId);
 const evidence=await readEvidence(Object.freeze({reviewId:request.reviewId,anchorHash:request.anchorHash}));
 const now=nowSeconds();
 requireBoundJob(job,request,evidence,now);
 const result=inspect(args.config,index,request,evidence,now);
 // Distributed claim is requested before packet release. An uncertain claim
 // is not retried; a failed local claim also leaves the DB claim quarantined.
 require(await claimJob({reviewId:request.reviewId,request,index,evidenceHash:result.evidenceHash})===true,"Durable signer claim rejected");
 requireBoundJob(job,request,evidence,nowSeconds());
 const packet=await runIndependentFixtureSigner({...args,readEvidence:async()=>evidence});
 return {...packet,jobReviewId:request.reviewId};
}
export function assembleBoundFixtureQuorum({config,job,request,submissions,now}){
 require(Array.isArray(submissions)&&submissions.length===3,"Three bound submissions required");
 for(const s of submissions){
  require(s.jobReviewId===request.reviewId,"Unbound signer submission");
  requireBoundJob(job,request,s.evidence,now);
 }
 return assembleIndependentFixtureQuorum({config,request,submissions,now});
}

// Trusted offline fixture producer. No browser input, no transport, no live signer keys.
// The injected RPC must be service-only; it atomically matches persisted signer claims.
export async function provisionBoundFixtureArtifact({config,job,request,submissions,now,rpc}){
 require(typeof rpc==="function","Trusted service RPC required");
 const assembled=assembleBoundFixtureQuorum({config,job,request,submissions,now});
 const sorted=[...submissions].sort((a,b)=>a.index-b.index);
 const verified=sorted.map(s=>inspect(config,s.index,request,s.evidence,now));
 const q=assembled.body.beginParse();q.loadUint(32);const quote=q.loadRef().beginParse();
 quote.loadUint(32);quote.loadInt(32);quote.loadAddress();quote.loadUintBig(256);quote.loadUintBig(128);quote.loadUintBig(64);
 const parties=quote.loadRef().beginParse();parties.loadAddress();const recipientCommitment=parties.loadUintBig(256).toString(16).padStart(64,"0");
 const artifact={fixtureOnly:true,codeBoc:config.code.toBoc().toString("base64"),bodyBoc:assembled.body.toBoc().toString("base64"),bodyHash:cellHash(assembled.body),validators:[...config.policy.validators],recipientCommitment,chainEpoch:verified[0].input.chain.epoch,evidenceHashes:verified.map(v=>v.evidenceHash),auditPackets:sorted.map(s=>s.auditPacket)};
 const r=await rpc("v4_offchain_provision_payment_fixture",{p_review:request.reviewId,p_request:request,p_artifact:artifact});
 require(!r?.error&&r?.data===true,"Fixture provisioning unavailable or already consumed");
 return Object.freeze({reviewId:request.reviewId,bodyHash:artifact.bodyHash,fixtureOnly:true,paymentEnabled:false,mayBroadcast:false});
}
