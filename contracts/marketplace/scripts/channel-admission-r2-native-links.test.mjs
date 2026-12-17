import test from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {beginCell} from "@ton/core";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {R2_CHECKPOINT,decodeNativePartialProof,inspectCheckpointRoute,collectCheckpointRoute,inspectOrdinaryForwardLink,encodeR2GetBlockProof} from "./channel-admission-r2-native-links.mjs";
import {archiveNativeRoute,readNativeRouteArchive,reviewNativeHistoricalComponents} from "./channel-admission-r2-native-archive.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex"),u=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b},bool=b=>u(b?0x997275b5:0xbc799737);
const id=(n,r="A",f="B")=>"(-1,8000000000000000,"+n+"):"+r.repeat(64)+":"+f.repeat(64);
function bid(x){const m=/\((?:-1),8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})/.exec(x),sh=Buffer.alloc(8);sh.writeBigUInt64LE(1n<<63n);return Buffer.concat([u(-1),sh,u(Number(m[1])),Buffer.from(m[2],"hex"),Buffer.from(m[3],"hex")])}
function bytes(b){let h;if(b.length<254)h=Buffer.from([b.length]);else{h=Buffer.alloc(4);h[0]=254;h.writeUIntLE(b.length,1,3)}return Buffer.concat([h,b,Buffer.alloc((4-(h.length+b.length)%4)%4)])}
const fake=Buffer.from([1,2,3]),signature={nodeId:"1".repeat(64),signature:"2".repeat(128)};
function forward(from,to,{sourceProof=fake,destProof=fake,sigs=[signature],key=true,setHash=7,cc=8,simplex=false}={}){
 const sigsBytes=Buffer.concat([u(sigs.length),...sigs.flatMap(s=>[Buffer.from(s.nodeId,"hex"),bytes(Buffer.from(s.signature,"hex"))])]);
 return Buffer.concat([u(0x520fce1c),bool(key),bid(from),bid(to),bytes(destProof),bytes(sourceProof),u(simplex?0xac249800:0xf644a6e6),u(simplex?cc:setHash),u(simplex?setHash:cc),sigsBytes,...(simplex?[Buffer.alloc(32,9),u(10),bytes(fake)]:[])])
}
function partial(from,to,complete,steps=[forward(from,to)]){return Buffer.concat([u(0x8ed0d2c1),bool(complete),bid(from),bid(to),u(steps.length),...steps])}
const mid=id(58834989),target=id(58834990,"C","D");
const deny=r=>{for(const k of ["checkpointToMasterchainVerified","offlineReplayVerified","nativeReplayVerified","historicalPaymentAuthenticated","paymentConfirmed","mayBroadcast","maySign","validatorSetDerivedFromChain","simplexConsensusVerified"])assert.equal(r[k],false,k)};
test("raw TL exact checkpoint continuation; incomplete, duplicate, forged target and trailing bytes rejected",async()=>{
 const a=partial(R2_CHECKPOINT,mid,false),b=partial(mid,target,true);
 const r=inspectCheckpointRoute({target,responses:[a,b]});assert.equal(r.links,2);deny(r);
 let calls=0;const collected=await collectCheckpointRoute({target,readRaw:async q=>{assert.deepEqual(q,encodeR2GetBlockProof(calls?mid:R2_CHECKPOINT,target));return [a,b][calls++]}});
 assert.deepEqual(collected,[a,b]);
 for(const responses of [[a],[b],[a,a],[partial(R2_CHECKPOINT,id(58834990,"E","F"),true)],[Buffer.concat([partial(R2_CHECKPOINT,target,true),Buffer.alloc(4)])],[partial(R2_CHECKPOINT,target,true,[forward(R2_CHECKPOINT,target,{sigs:[signature,signature]})])]])assert.throws(()=>inspectCheckpointRoute({target,responses}));
 const sx=decodeNativePartialProof(partial(R2_CHECKPOINT,target,true,[forward(R2_CHECKPOINT,target,{simplex:true})]));assert.equal(sx.steps[0].set.kind,"simplex");deny(inspectOrdinaryForwardLink({link:sx.steps[0]}));
 assert.throws(()=>decodeNativePartialProof(a.subarray(0,a.length-1)));
});
function header(n,key=true,network=-3){
 const z=beginCell().endCell(),info=beginCell().storeUint(0x9bc7a987,32).storeUint(0,32).storeBit(false).storeUint(0,5).storeBit(key).storeBit(false).storeUint(0,8).storeUint(n,32).endCell();
 const root=beginCell().storeUint(0x11ef55aa,32).storeInt(network,32).storeRef(info).storeRef(z).storeRef(z).storeRef(z).endCell();
 const proof=beginCell().storeUint(3,8).storeBuffer(root.hash(0)).storeUint(root.depth(0),16).storeRef(root).endCell({exotic:true}).toBoc();
 const block="(-1,8000000000000000,"+n+"):"+root.hash().toString("hex").toUpperCase()+":"+hash(root.toBoc()).toUpperCase();return {block,proof,root};
}
test("ordinary actual Ed25519 weight and Merkle roots, wrong keys/weight/root/network rejected",()=>{
 const from=header(58834989),to=header(58834990),ks=Array.from({length:3},()=>generateKeyPairSync("ed25519"));
 const validators=ks.map(k=>({publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),weight:"1"}));
 const message=Buffer.concat([u(0xc50b6e70),to.root.hash(),Buffer.from(hash(to.root.toBoc()),"hex")]);
 const sigs=ks.map((k,i)=>({nodeId:hash(Buffer.concat([u(0x4813b4c6),Buffer.from(validators[i].publicKey,"hex")])),signature:sign(null,message,k.privateKey).toString("hex")}));
 const opts={sourceProof:from.proof,destProof:to.proof,sigs};
 const link=decodeNativePartialProof(partial(from.block,to.block,true,[forward(from.block,to.block,opts)])).steps[0];
 const trustedSet={fixtureOnly:true,from:from.block,to:to.block,validatorSetHash:7,catchainSeqno:8,validators};
 const r=inspectOrdinaryForwardLink({link,trustedSet});assert.equal(r.fixtureSignatureWeightVerified,true);assert.equal(r.signedWeight,"3");deny(r);
 for(const patch of [{...link,sourceProof:to.proof},{...link,destProof:header(58834990,true,-239).proof},{...link,set:{...link.set,signatures:sigs.slice(0,2)}},{...link,set:{...link.set,signatures:[{...sigs[0],signature:"0".repeat(128)},...sigs.slice(1)]}},{...link,toKeyBlock:false}]){
  const v=inspectOrdinaryForwardLink({link:patch,trustedSet});assert.equal(v.classification,"quarantined");deny(v);
 }
 assert.equal(inspectOrdinaryForwardLink({link,trustedSet:{...trustedSet,catchainSeqno:9}}).classification,"quarantined");
});
test("raw archive exact historical binding and corruption, no promotion without full history",()=>{
 const d=mkdtempSync(join(tmpdir(),"r2-native-"));
 try{
  const responses=[partial(R2_CHECKPOINT,target,true)],historicalArchiveHash="a".repeat(64);
  const a=archiveNativeRoute({directory:d,target,responses,historicalArchiveHash});deny(a);
  assert.deepEqual(readNativeRouteArchive({directory:d,target,archiveHash:a.archiveHash,historicalArchiveHash}),responses);
  assert.throws(()=>readNativeRouteArchive({directory:d,target,archiveHash:a.archiveHash,historicalArchiveHash:"b".repeat(64)}));
  const r=reviewNativeHistoricalComponents({historicalDirectory:d,historicalArchiveHash,routeDirectory:d,routes:[{target,archiveHash:a.archiveHash}],trustedSets:[]});assert.equal(r.classification,"quarantined");deny(r);
  writeFileSync(join(d,a.archiveHash,"part-000.tl"),Buffer.from([1]));assert.throws(()=>readNativeRouteArchive({directory:d,target,archiveHash:a.archiveHash,historicalArchiveHash}));
 }finally{rmSync(d,{recursive:true,force:true})}
});

test("mixed raw route overshoot/backward archive restore and exact binding",async()=>{
 const {inspectMixedCheckpointRoute,collectMixedCheckpointRoute}=await import("./channel-admission-r2-native-links.mjs");
 const {restoreMixedNativeRoute}=await import("./channel-admission-r2-native-archive.mjs");
 const later=id(58834991,"E","F"),back=Buffer.concat([u(0xef7e1bef),bool(true),bid(later),bid(target),bytes(fake),bytes(fake),bytes(fake)]);
 const parts=[partial(R2_CHECKPOINT,later,false),partial(later,target,true,[back])];
 assert.equal(inspectMixedCheckpointRoute({target,responses:parts}).links,2);
 let calls=0;assert.deepEqual(await collectMixedCheckpointRoute({target,readRaw:async()=>parts[calls++]}),parts);
 assert.throws(()=>inspectCheckpointRoute({target,responses:parts}));
 assert.throws(()=>inspectMixedCheckpointRoute({target,responses:[parts[0],parts[0]]}));
 const src=mkdtempSync(join(tmpdir(),"r2-mixed-src-")),dst=mkdtempSync(join(tmpdir(),"r2-mixed-dst-")),historicalArchiveHash="a".repeat(64);
 try{
  const a=archiveNativeRoute({directory:src,historicalArchiveHash,target,responses:parts,mixed:true});deny(a);
  assert.throws(()=>readNativeRouteArchive({directory:src,archiveHash:a.archiveHash,historicalArchiveHash,target}));
  const b=restoreMixedNativeRoute({sourceDirectory:src,destinationDirectory:dst,historicalArchiveHash,target,archiveHash:a.archiveHash});assert.equal(b.archiveHash,a.archiveHash);
  assert.deepEqual(readNativeRouteArchive({directory:dst,archiveHash:b.archiveHash,historicalArchiveHash,target,mixed:true}),parts);
  writeFileSync(join(src,a.archiveHash,"part-000.tl"),Buffer.from([1]));
  assert.throws(()=>restoreMixedNativeRoute({sourceDirectory:src,destinationDirectory:dst,historicalArchiveHash,target,archiveHash:a.archiveHash}));
 }finally{for(const d of [src,dst])rmSync(d,{recursive:true,force:true})}
});

test("final cross-anchor exact archived routes reject fork, substitution and corrupted restore",async()=>{
 const {inspectArchivedAnchorSet}=await import("./channel-admission-r2-final-review.mjs");
 const {restoreMixedNativeRoute}=await import("./channel-admission-r2-native-archive.mjs");
 const a=id(58834991,"E","F"),b=id(58834992,"1","2"),fork=id(58834989,"3","4");
 const d=mkdtempSync(join(tmpdir(),"r2-anchor-set-")),backup=mkdtempSync(join(tmpdir(),"r2-anchor-backup-")),historicalArchiveHash="a".repeat(64);
 const put=(target,responses)=>{const x=archiveNativeRoute({directory:d,historicalArchiveHash,target,responses,mixed:true});return {target,archiveHash:x.archiveHash}};
 try{
  const r1=put(a,[partial(R2_CHECKPOINT,mid,false),partial(mid,a,true)]);
  const r2=put(b,[partial(R2_CHECKPOINT,mid,false),partial(mid,b,true)]);
  const set=inspectArchivedAnchorSet({directory:d,historicalArchiveHash,anchors:[a,b],routes:[r2,r1]});
  assert.equal(set.totalLinks,4);assert.equal(set.distinctBlockHeights,4);
  const evil=put(b,[partial(R2_CHECKPOINT,fork,false),partial(fork,b,true)]);
  assert.throws(()=>inspectArchivedAnchorSet({directory:d,historicalArchiveHash,anchors:[a,b],routes:[r1,evil]}),/cross-anchor conflicting block/);
  assert.throws(()=>inspectArchivedAnchorSet({directory:d,historicalArchiveHash,anchors:[a,b],routes:[r1,r1]}));
  assert.throws(()=>inspectArchivedAnchorSet({directory:d,historicalArchiveHash:"b".repeat(64),anchors:[a,b],routes:[r1,r2]}));
  for(const r of [r1,r2])restoreMixedNativeRoute({sourceDirectory:d,destinationDirectory:backup,historicalArchiveHash,...r});
  assert.deepEqual(inspectArchivedAnchorSet({directory:backup,historicalArchiveHash,anchors:[a,b],routes:[r1,r2]}).records.map(x=>x.rawHashes),set.records.map(x=>x.rawHashes));
  writeFileSync(join(backup,r2.archiveHash,"part-001.tl"),Buffer.from([1]));
  assert.throws(()=>inspectArchivedAnchorSet({directory:backup,historicalArchiveHash,anchors:[a,b],routes:[r1,r2]}));
 }finally{for(const x of [d,backup])rmSync(x,{recursive:true,force:true})}
});
