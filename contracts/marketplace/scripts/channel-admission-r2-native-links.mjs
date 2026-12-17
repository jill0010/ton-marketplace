// R2 B: raw LiteServer TL proof capture + offline component checks.
// Protocol reference: ton/tl/generate/scheme/lite_api.tl and
// crypto/block/check-proof.cpp, signature-set.cpp. Not a consensus verifier.
import {Cell} from "@ton/core";
import {createHash,createPublicKey,verify} from "node:crypto";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
const need=(x,m)=>{if(!x)throw Error(m)};
const hash=b=>createHash("sha256").update(b).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const u32=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const tags=Object.freeze({partial:0x8ed0d2c1,back:0xef7e1bef,forward:0x520fce1c,ordinary:0xf644a6e6,simplex:0xac249800,yes:0x997275b5,no:0xbc799737,getProof:0x8aea9c44});
const MAX_RESPONSE=16*1024*1024,MAX_TOTAL=48*1024*1024,MAX_PARTS=32,MAX_LINKS=256;
export const R2_CHECKPOINT="(-1,8000000000000000,58834988):"+Buffer.from("jHEWFMBqUT4CbdFFby8Bo7W0EvWpn/GwUOI+mxAyMdk=","base64").toString("hex").toUpperCase()+":"+Buffer.from("iYwlpFmaM76gtELoDsOHdGHqrIJLSX67vGcPfQd5Jdc=","base64").toString("hex").toUpperCase();
export const r2ProofFlags=Object.freeze({networkGlobalId:-3,fixtureOnly:true,checkpointToMasterchainVerified:false,offlineReplayVerified:false,nativeReplayVerified:false,historicalPaymentAuthenticated:false,paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,maySign:false,mayNotifyDelivery:false,refundAuthorized:false,validatorSetDerivedFromChain:false,simplexConsensusVerified:false,externalImmutableBackupVerified:false});
const deny=stage=>Object.freeze({classification:"quarantined",stage,...r2ProofFlags});
function block(id){
 const canonical=parseLiteBlockId(id,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(canonical);
 need(m&&hex(m[2].toLowerCase())&&hex(m[3].toLowerCase()),"invalid masterchain identity");
 return {canonical,seqno:Number(m[1]),rootHash:m[2].toLowerCase(),fileHash:m[3].toLowerCase()};
}
const int=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x>>>0);return b};
function blockBytes(id){const b=block(id),sh=Buffer.alloc(8);sh.writeBigUInt64LE(1n<<63n);return Buffer.concat([int(-1),sh,int(b.seqno),Buffer.from(b.rootHash,"hex"),Buffer.from(b.fileHash,"hex")])}
export function encodeR2GetBlockProof(from,to){
 need(block(from).seqno<block(to).seqno,"forward request required");
 return Buffer.concat([int(tags.getProof),int(1),blockBytes(from),blockBytes(to)]);
}
class Reader{
 constructor(b){need(Buffer.isBuffer(b)&&b.length>0&&b.length<=MAX_RESPONSE,"bounded TL response");this.b=b;this.i=0}
 take(n){need(Number.isSafeInteger(n)&&n>=0&&n<=this.b.length-this.i,"truncated TL");const r=this.b.subarray(this.i,this.i+n);this.i+=n;return r}
 uint(){return this.take(4).readUInt32LE()}
 bool(){const t=this.uint();need(t===tags.yes||t===tags.no,"invalid TL Bool");return t===tags.yes}
 bytes(max=8*1024*1024){
  const a=this.take(1)[0];let len=a,header=1;
  if(a===254){len=this.take(3).readUIntLE(0,3);header=4;need(len>=254,"noncanonical TL length")}
  else need(a<254,"invalid TL length");
  need(len>0&&len<=max,"bounded TL bytes");const b=this.take(len);need(this.take((4-(len+header)%4)%4).every(x=>x===0),"nonzero TL padding");return b
 }
 vector(max,fn){const n=this.uint();need(n>0&&n<=max,"bounded TL vector");return Array.from({length:n},()=>fn())}
 id(){
  need(this.uint()===0xffffffff&&this.take(8).readBigUInt64LE()===(1n<<63n),"masterchain only");
  const seq=this.uint(),r=this.take(32).toString("hex"),f=this.take(32).toString("hex");return block("(-1,8000000000000000,"+seq+"):"+r+":"+f).canonical
 }
}
export function decodeNativePartialProof(bytes){
 const r=new Reader(bytes);need(r.uint()===tags.partial,"unexpected TL constructor");
 const complete=r.bool(),from=r.id(),to=r.id();
 const steps=r.vector(MAX_LINKS,()=>{
  const t=r.uint();need(t===tags.forward||t===tags.back,"unknown proof link");
  const toKeyBlock=r.bool(),from=r.id(),to=r.id(),destProof=r.bytes(),sourceProof=r.bytes();
  const forward=t===tags.forward;
  need(forward?block(from).seqno<block(to).seqno:block(from).seqno>block(to).seqno,"link direction");
  if(!forward)return {kind:"backward",toKeyBlock,from,to,destProof,sourceProof,stateProof:r.bytes()};
  const s=r.uint();need(s===tags.ordinary||s===tags.simplex,"unsupported signature set");
  const first=r.uint(),second=r.uint(),ordinary=s===tags.ordinary;
  const signatures=r.vector(1024,()=>{const nodeId=r.take(32).toString("hex"),signature=r.bytes(64);need(hex(nodeId)&&signature.length===64,"signature");return {nodeId,signature:signature.toString("hex")}});
  need(new Set(signatures.map(x=>x.nodeId)).size===signatures.length,"duplicate validator");
  const set={kind:ordinary?"ordinary":"simplex",validatorSetHash:ordinary?first:second,catchainSeqno:ordinary?second:first,signatures};
  if(!ordinary){set.sessionId=r.take(32).toString("hex");need(hex(set.sessionId),"session");set.slot=r.uint();set.candidate=r.bytes()}
  return {kind:"forward",toKeyBlock,from,to,destProof,sourceProof,set};
 });
 need(r.i===bytes.length,"trailing TL bytes");
 let previous=from;const visited=new Set([from]);
 for(const s of steps){need(s.from===previous&&!visited.has(s.to),"broken or cyclic link");visited.add(s.to);previous=s.to}
 need(previous===to&&from!==to,"partial endpoint mismatch");
 return {complete,from,to,steps,rawHash:hash(bytes)};
}
// Capture path policy: forward-only, no overshoot or alternate same-height
// identity, strict response continuity from a fixed checkpoint. Some valid
// native chains need back-links; those are not supported by this first policy.
export function inspectCheckpointRoute({target,responses}={}){
 const end=block(target);need(end.seqno>block(R2_CHECKPOINT).seqno,"target predates checkpoint");
 need(Array.isArray(responses)&&responses.length>0&&responses.length<=MAX_PARTS,"response count");
 let from=R2_CHECKPOINT,total=0,links=0;const parts=[];
 for(let i=0;i<responses.length;i++){
  const b=responses[i];need(Buffer.isBuffer(b),"raw TL bytes");total+=b.length;need(total<=MAX_TOTAL,"proof byte budget");
  const p=decodeNativePartialProof(b);links+=p.steps.length;need(links<=MAX_LINKS,"link budget");
  need(p.from===from&&p.steps.every(s=>s.kind==="forward"&&block(s.to).seqno<=end.seqno),"checkpoint continuity or unsupported back link");
  const reached=p.to===end.canonical;
  need(block(p.to).seqno<=end.seqno&&(block(p.to).seqno!==end.seqno||reached)&&p.complete===reached&&reached===(i===responses.length-1),"incomplete or wrong target");
  parts.push(p);from=p.to;
 }
 return {target:end.canonical,parts,links,rawHashes:parts.map(p=>p.rawHash),routeStructureMatched:true,...r2ProofFlags};
}
// Injected raw transport receives only exact read-only getBlockProof query
// bytes. The adapter does not itself establish ADNL or trust the transport.
export async function collectCheckpointRoute({target,readRaw}={}){
 const end=block(target);need(end.seqno>block(R2_CHECKPOINT).seqno&&typeof readRaw==="function","exact read-only target");
 let from=R2_CHECKPOINT,total=0,links=0;const responses=[];
 for(let i=0;i<MAX_PARTS;i++){
  const bytes=await readRaw(encodeR2GetBlockProof(from,end.canonical));
  const p=decodeNativePartialProof(bytes);total+=bytes.length;links+=p.steps.length;
  need(total<=MAX_TOTAL&&links<=MAX_LINKS&&p.from===from&&p.steps.every(s=>s.kind==="forward"&&block(s.to).seqno<=end.seqno),"capture continuity");
  const reached=p.to===end.canonical;need(block(p.to).seqno<=end.seqno&&(block(p.to).seqno!==end.seqno||reached)&&p.complete===reached,"capture endpoint");
  responses.push(Buffer.from(bytes));from=p.to;
  if(reached){inspectCheckpointRoute({target:end.canonical,responses});return responses}
 }
 throw Error("incomplete route");
}
function header(bytes,id){
 const b=block(id),roots=Cell.fromBoc(bytes);
 need(roots.length===1&&roots[0].isExotic&&roots[0].type===3&&roots[0].refs.length===1,"native MerkleProof required");
 const root=roots[0].refs[0];need(!root.isExotic&&root.hash(0).toString("hex")===b.rootHash,"proof root mismatch");
 const s=root.beginParse();need(s.loadUint(32)===0x11ef55aa&&s.loadInt(32)===-3,"proof block network");
 const info=s.loadRef().beginParse();need(info.loadUint(32)===0x9bc7a987,"block info");info.loadUint(32);need(!info.loadBit(),"not masterchain");info.skip(5);const keyBlock=info.loadBit();info.skip(1);need(info.loadUint(8)<=1&&info.loadUint(32)===b.seqno,"header height");
 return {keyBlock};
}
// Verify ordinary TON signature bytes and >2/3 weight against an externally
// trusted *fixture* set bound to this exact link. Source key-block config
// extraction and native validator selection/hash derivation are NOT done.
export function inspectOrdinaryForwardLink({link,trustedSet}={}){
 try{
  need(link?.kind==="forward"&&link.set?.kind==="ordinary"&&block(link.from).seqno<block(link.to).seqno,"unsupported link");
  const source=header(link.sourceProof,link.from),dest=header(link.destProof,link.to);need(source.keyBlock&&dest.keyBlock===link.toKeyBlock,"key-block binding");
  need(trustedSet?.fixtureOnly===true&&trustedSet.from===link.from&&trustedSet.to===link.to&&u32(trustedSet.validatorSetHash)&&u32(trustedSet.catchainSeqno)&&trustedSet.validatorSetHash===link.set.validatorSetHash&&trustedSet.catchainSeqno===link.set.catchainSeqno,"external set binding");
  need(Array.isArray(trustedSet.validators)&&trustedSet.validators.length>0&&trustedSet.validators.length<=1024,"validator set");
  const map=new Map();let total=0n,signed=0n;
  for(const v of trustedSet.validators){
   need(hex(v.publicKey)&&typeof v.weight==="string"&&/^[1-9][0-9]{0,19}$/.test(v.weight),"validator");
   const weight=BigInt(v.weight);need(weight<(1n<<64n),"weight");
   const id=hash(Buffer.concat([int(0x4813b4c6),Buffer.from(v.publicKey,"hex")]));need(!map.has(id),"duplicate validator key");map.set(id,{...v,weight});total+=weight;
  }
  need(total<(1n<<64n),"total weight");
  const t=block(link.to),message=Buffer.concat([int(0xc50b6e70),Buffer.from(t.rootHash,"hex"),Buffer.from(t.fileHash,"hex")]),used=new Set();
  need(Array.isArray(link.set.signatures)&&link.set.signatures.length>0&&link.set.signatures.length<=1024,"signatures");
  for(const sig of link.set.signatures){
   const v=map.get(sig.nodeId);need(v&&!used.has(sig.nodeId)&&typeof sig.signature==="string"&&/^[0-9a-f]{128}$/.test(sig.signature),"unknown or duplicate signature");
   const key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+v.publicKey,"hex"),format:"der",type:"spki"});
   need(verify(null,message,key,Buffer.from(sig.signature,"hex")),"invalid signature");used.add(sig.nodeId);signed+=v.weight;
  }
  need(3n*signed>2n*total,"insufficient signed weight");
  return Object.freeze({classification:"ordinary_signature_component_review_only",sourceRootMatched:true,destinationRootMatched:true,fixtureSignatureWeightVerified:true,signedWeight:String(signed),totalWeight:String(total),...r2ProofFlags});
 }catch{return deny("ordinary_signature_component")}
}

// Structural mixed route: no authentication claim. Supports a forward
// overshoot followed by a backward link, without revisiting a height.
export function inspectMixedCheckpointRoute({target,responses}={}){
 const end=block(target),start=block(R2_CHECKPOINT);need(end.seqno>start.seqno&&Array.isArray(responses)&&responses.length>0&&responses.length<=MAX_PARTS,"route bound");
 let from=start.canonical,total=0,links=0;const seen=new Set([start.seqno]),parts=[];
 for(let i=0;i<responses.length;i++){
  const bytes=responses[i];need(Buffer.isBuffer(bytes),"raw proof");total+=bytes.length;need(total<=MAX_TOTAL,"route bytes");
  const p=decodeNativePartialProof(bytes);need(p.from===from,"route gap");
  for(const l of p.steps){const t=block(l.to);need(t.seqno>=start.seqno&&!seen.has(t.seqno)&&++links<=MAX_LINKS,"route cycle/fork/bound");seen.add(t.seqno)}
  from=p.to;const reached=from===end.canonical;need(p.complete===reached&&reached===(i===responses.length-1),"route endpoint");parts.push(p);
 }
 return {target:end.canonical,parts,links,rawHashes:parts.map(p=>p.rawHash),routeStructureMatched:true,...r2ProofFlags};
}
export async function collectMixedCheckpointRoute({target,readRaw}={}){
 const end=block(target),start=block(R2_CHECKPOINT);need(end.seqno>start.seqno&&typeof readRaw==="function","read-only target");
 let from=start.canonical,total=0,links=0;const seen=new Set([start.seqno]),responses=[];
 for(let i=0;i<MAX_PARTS;i++){
  const b=await readRaw(Buffer.concat([int(tags.getProof),int(1),blockBytes(from),blockBytes(end.canonical)]));
  const p=decodeNativePartialProof(b);total+=b.length;need(total<=MAX_TOTAL&&p.from===from,"capture route");
  for(const l of p.steps){const t=block(l.to);need(t.seqno>=start.seqno&&!seen.has(t.seqno)&&++links<=MAX_LINKS,"capture cycle/fork");seen.add(t.seqno)}
  from=p.to;const reached=from===end.canonical;need(p.complete===reached,"capture endpoint");responses.push(Buffer.from(b));
  if(reached){inspectMixedCheckpointRoute({target:end.canonical,responses});return responses}
 }
 throw Error("incomplete mixed route");
}
