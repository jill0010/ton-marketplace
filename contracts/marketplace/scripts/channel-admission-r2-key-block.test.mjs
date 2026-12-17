import test from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {beginCell,Dictionary} from "@ton/core";
import {computeMasterchainValidatorHash,selectMasterchainValidators,reviewKeyBlockForwardLink,reviewKeyBlockCheckpointRoute} from "./channel-admission-r2-key-block.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex"),u=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b};
const keys=Array.from({length:4},()=>generateKeyPairSync("ed25519")),rows=keys.map((k,i)=>({publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),weight:String(i+1),adnlAddress:i%2?"a".repeat(64):"0".repeat(64)}));
const z=beginCell().endCell(),now=1700000000,cc=77,seq=58834989;
const valCodec={serialize(v,b){b.storeUint(v.adnlAddress==="0".repeat(64)?0x53:0x73,8).storeUint(0x8e81278a,32).storeBuffer(Buffer.from(v.publicKey,"hex")).storeUint(BigInt(v.weight),64);if(v.adnlAddress!=="0".repeat(64))b.storeBuffer(Buffer.from(v.adnlAddress,"hex"))},parse(){throw Error("fixture write only")}};
function vset(list,{legacy=false,totalWeight=10n,main=3,until=now+100}={}){
 const d=Dictionary.empty(Dictionary.Keys.Uint(16),valCodec);list.forEach((v,i)=>d.set(i,v));
 const b=beginCell().storeUint(legacy?0x11:0x12,8).storeUint(now-100,32).storeUint(until,32).storeUint(list.length,16).storeUint(main,16);
 return (legacy?b.storeDictDirect(d):b.storeUint(totalWeight,64).storeDict(d)).endCell();
}
function config({list=rows,temporary=false,shuffle=false,legacy=false,badWeight=false,until=now+100}={}){
 const d=Dictionary.empty(Dictionary.Keys.Uint(32),Dictionary.Values.Cell());
 d.set(28,beginCell().storeUint(0xc2,8).storeUint(0,7).storeBit(shuffle).storeUint(200,32).storeUint(100,32).storeUint(100,32).storeUint(4,32).endCell());
 d.set(34,vset(temporary?[...list].reverse():list,{legacy,totalWeight:badWeight?11n:10n,until}));
 if(temporary)d.set(35,vset(list,{legacy,totalWeight:10n,until}));
 return beginCell().storeDictDirect(d).endCell();
}
function block(n,key,configRoot,{ccSeq=cc,vhash=0,time=now,prev=seq,network=-3,stateUpdate=z,prevRef=z}={}){
 const info=beginCell().storeUint(0x9bc7a987,32).storeUint(0,32).storeUint(0,6).storeBit(key).storeBit(false).storeUint(0,8).storeUint(n,32).storeUint(0,32).storeUint(0,2).storeUint(0,6).storeInt(-1,32).storeUint(0,64).storeUint(time,32).storeUint(1,64).storeUint(2,64).storeUint(vhash,32).storeUint(ccSeq,32).storeUint(n-1,32).storeUint(key?seq-1:prev,32).storeRef(prevRef).endCell();
 const extra=beginCell().storeUint(0x4a33f6fd,32).storeRef(z).storeRef(z).storeRef(z).storeBuffer(Buffer.alloc(64)).storeBit(Boolean(configRoot));
 if(configRoot){const m=beginCell().storeUint(0xcca5,16).storeBit(true).storeBit(false).storeBit(false).storeCoins(0).storeBit(false).storeCoins(0).storeBit(false).storeRef(z).storeBuffer(Buffer.alloc(32,7)).storeRef(configRoot).endCell();extra.storeRef(m)}
 const root=beginCell().storeUint(0x11ef55aa,32).storeInt(network,32).storeRef(info).storeRef(z).storeRef(stateUpdate).storeRef(extra.endCell()).endCell();
 const proof=beginCell().storeUint(3,8).storeBuffer(root.hash(0)).storeUint(root.depth(0),16).storeRef(root).endCell({exotic:true}).toBoc();
 return {id:"(-1,8000000000000000,"+n+"):"+root.hash().toString("hex").toUpperCase()+":"+hash(root.toBoc()).toUpperCase(),root,proof};
}
function fixture(opts={}){
 const from=block(seq,true,config(opts),{time:now-10}),selected=selectMasterchainValidators(rows,3,cc,opts.shuffle??false),vhash=computeMasterchainValidatorHash(cc,selected),to=block(seq+1,false,null,{vhash,...opts.dest});
 const msg=Buffer.concat([u(0xc50b6e70),to.root.hash(),Buffer.from(hash(to.root.toBoc()),"hex")]);
 const signatures=selected.map(v=>{const i=rows.findIndex(x=>x.publicKey===v.publicKey);return {nodeId:hash(Buffer.concat([u(0x4813b4c6),Buffer.from(v.publicKey,"hex")])),signature:sign(null,msg,keys[i].privateKey).toString("hex")}});
 return {kind:"forward",from:from.id,to:to.id,sourceProof:from.proof,destProof:to.proof,toKeyBlock:false,set:{kind:"ordinary",validatorSetHash:vhash,catchainSeqno:cc,signatures}};
}
const deny=r=>{for(const k of ["checkpointToMasterchainVerified","validatorSetDerivedFromChain","fullCatchainTransitionVerified","offlineReplayVerified","nativeReplayVerified","paymentConfirmed","maySign","mayBroadcast"])assert.equal(r[k],false,k)};
test("key-block config path derives ordinary validator list, temporary parameter priority and weighted signatures",()=>{
 for(const opts of [{},{legacy:true},{temporary:true},{shuffle:true}]){
  const r=reviewKeyBlockForwardLink({link:fixture(opts)});assert.equal(r.classification,"key_block_config_component_review_only",JSON.stringify(r));assert.equal(r.validatorCount,3);assert.equal(r.validatorParam,opts.temporary?35:34);assert.equal(r.signedWeight,"6");assert.equal(r.validatorSelectionMatched,true);deny(r);
 }
});
test("malicious validator replacement, wrong set hash and catchain or expired set fail closed",()=>{
 const good=fixture(),bad=fixture({list:[...rows].reverse()}),tampered={...good,sourceProof:bad.sourceProof};
 const cases=[tampered,bad,fixture({badWeight:true}),fixture({until:now}),fixture({dest:{ccSeq:cc+1}}),fixture({dest:{prev:seq-1}}),fixture({dest:{network:-239}}),{...good,set:{...good.set,validatorSetHash:(good.set.validatorSetHash+1)>>>0}},{...good,set:{...good.set,signatures:good.set.signatures.slice(0,1)}},{...good,set:{...good.set,kind:"simplex"}}];
 for(const link of cases){const r=reviewKeyBlockForwardLink({link});assert.equal(r.classification,"quarantined",JSON.stringify(r));deny(r)}
 deny(reviewKeyBlockCheckpointRoute({target:good.to,responses:[]}));
});
test("validator hash is sensitive to order, ADNL, weight and Catchain; shuffle deterministic",()=>{
 const a=computeMasterchainValidatorHash(cc,rows);
 for(const b of [computeMasterchainValidatorHash(cc+1,rows),computeMasterchainValidatorHash(cc,[...rows].reverse()),computeMasterchainValidatorHash(cc,[{...rows[0],weight:"2"},...rows.slice(1)]),computeMasterchainValidatorHash(cc,[{...rows[0],adnlAddress:"1".repeat(64)},...rows.slice(1)])])assert.notEqual(a,b);
 assert.deepEqual(selectMasterchainValidators(rows,3,cc,true),selectMasterchainValidators(rows,3,cc,true));
 assert.equal(new Set(selectMasterchainValidators(rows,4,cc,true).map(x=>x.publicKey)).size,4);
});

test("Simplex final-vote signatures bind exact candidate, slot and session; notarize cannot finalize",async()=>{
 const {simplexFinalVoteBytes,reviewSimplexForwardLink,deriveStandardSimplexSessionId,reviewDerivedSimplexSession}=await import("./channel-admission-r2-state-simplex.mjs");
 const crc=s=>{let c=0xffffffff;for(const x of Buffer.from(s)){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0};
 const tag=s=>u(crc(s));
 const link=fixture(),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(link.to),sh=Buffer.alloc(8);sh.writeBigUInt64LE(1n<<63n);
 const blockId=Buffer.concat([tag("tonNode.blockIdExt workchain:int shard:long seqno:int root_hash:int256 file_hash:int256 = tonNode.BlockIdExt"),u(-1),sh,u(Number(m[1])),Buffer.from(m[2],"hex"),Buffer.from(m[3],"hex")]);
 const candidate=Buffer.concat([tag("consensus.candidateHashDataOrdinary block:tonNode.blockIdExt collated_file_hash:int256 parent:consensus.CandidateParent = consensus.CandidateHashData"),blockId,Buffer.alloc(32,7),tag("consensus.candidateWithoutParents = consensus.CandidateParent")]);
 const sessionId="a".repeat(64),slot=10,bytes=simplexFinalVoteBytes({candidate,sessionId,slot,target:link.to});
 const signers=keys.slice(0,3),signatures=signers.map((k,i)=>({nodeId:hash(Buffer.concat([u(0x4813b4c6),Buffer.from(rows[i].publicKey,"hex")])),signature:sign(null,bytes,k.privateKey).toString("hex")}));
 const simplex={...link,set:{...link.set,kind:"simplex",sessionId,slot,candidate,signatures}};
 const r=reviewSimplexForwardLink({link:simplex,expectedSessionId:sessionId});assert.equal(r.classification,"simplex_final_vote_component_review_only",JSON.stringify(r));assert.equal(r.signedWeight,"6");assert.equal(r.simplexConsensusVerified,false);assert.equal(r.simplexSessionDerivedFromChain,false);
 const notarize=Buffer.from(bytes);tag("consensus.simplex.notarizeVote id:consensus.CandidateId = consensus.simplex.UnsignedVote").copy(notarize,37);
 for(const set of [{...simplex.set,slot:11},{...simplex.set,candidate:Buffer.concat([candidate,Buffer.from([0])])},{...simplex.set,signatures:signatures.slice(0,2)},{...simplex.set,signatures:signers.map((k,i)=>({...signatures[i],signature:sign(null,notarize,k.privateKey).toString("hex")}))}]){
  assert.equal(reviewSimplexForwardLink({link:{...simplex,set},expectedSessionId:sessionId}).classification,"quarantined");
 }
 assert.equal(reviewSimplexForwardLink({link:simplex,expectedSessionId:"b".repeat(64)}).classification,"quarantined");
 // A caller-selected session with valid signatures still fails independent derivation.
 assert.equal(reviewDerivedSimplexSession({link:simplex}).classification,"quarantined");
 const derived=deriveStandardSimplexSessionId(simplex);
 const payload=simplexFinalVoteBytes({candidate,sessionId:derived,slot,target:link.to});
 const derivedLink={...simplex,set:{...simplex.set,sessionId:derived,signatures:signers.map((k,i)=>({...signatures[i],signature:sign(null,payload,k.privateKey).toString("hex")}))}};
 const final=reviewDerivedSimplexSession({link:derivedLink});
 assert.equal(final.classification,"simplex_final_vote_component_review_only");assert.equal(final.standardSessionPreimageMatched,true);assert.equal(final.simplexSessionDerivedFromChain,false);assert.equal(final.simplexConsensusVerified,false);
 const evil=fixture({list:[...rows].reverse()});
 for(const bad of [{...derivedLink,sourceProof:evil.sourceProof},{...derivedLink,set:{...derivedLink.set,sessionId:"b".repeat(64)}},{...derivedLink,set:{...derivedLink.set,catchainSeqno:cc+1}}])assert.equal(reviewDerivedSimplexSession({link:bad}).classification,"quarantined");
});

test("standard Simplex groupNew derives session independently of supplied session",async()=>{
 const {deriveStandardSimplexSessionId}=await import("./channel-admission-r2-state-simplex.mjs");
 const a=fixture(),l={...a,set:{...a.set,kind:"simplex",sessionId:"1".repeat(64)}};
 const d=deriveStandardSimplexSessionId(l);assert.match(d,/^[0-9a-f]{64}$/);assert.notEqual(d,l.set.sessionId);
 assert.equal(deriveStandardSimplexSessionId({...l,set:{...l.set,sessionId:"2".repeat(64)}}),d);
});
test("positive unchanged and rotating Catchain state proofs under same config",async()=>{
 const {reviewCatchainStateTransition}=await import("./channel-admission-r2-state-simplex.mjs");
 const cfg=config(),selected=rows.slice(0,3),vhash=computeMasterchainValidatorHash(cc,selected),stateHash=computeMasterchainValidatorHash(0,selected);
 const proof=c=>beginCell().storeUint(3,8).storeBuffer(c.hash(0)).storeUint(c.depth(0),16).storeRef(c).endCell({exotic:true}).toBoc();
 const update=(a,b)=>beginCell().storeUint(4,8).storeBuffer(a.hash(0)).storeBuffer(b.hash(0)).storeUint(a.depth(0),16).storeUint(b.depth(0),16).storeRef(a).storeRef(b).endCell({exotic:true});
 const state=(n,time,cseq,rot,shortHash=stateHash)=>{
  const meta=beginCell().storeUint(0,16).storeUint(shortHash,32).storeUint(cseq,32).storeBit(rot).storeBit(false).storeBit(false).storeUint(0,64).storeBit(false).storeBit(false).endCell();
  const extra=beginCell().storeUint(0xcc26,16).storeBit(false).storeBuffer(Buffer.alloc(32,7)).storeRef(cfg).storeRef(meta).storeCoins(0).storeBit(false).endCell();
  return beginCell().storeUint(0x9023afe2,32).storeInt(-3,32).storeUint(0,2).storeUint(0,6).storeInt(-1,32).storeUint(0,64).storeUint(n,32).storeUint(0,32).storeUint(time,32).storeUint(2,64).storeUint(n-1,32).storeRef(z).storeBit(false).storeRef(z).storeRef(z).storeBit(true).storeRef(extra).endCell();
 };
 for(const [targetTime,rot] of [[now-1,false],[now,true]]){
  const st=state(seq,now-10,cc,false),from=block(seq,true,cfg,{time:now-10,stateUpdate:update(z,st)});
  const prevRef=beginCell().storeUint(2,64).storeUint(seq,32).storeBuffer(from.root.hash()).storeBuffer(Buffer.from(hash(from.root.toBoc()),"hex")).endCell();
  const after=state(seq+1,targetTime,cc+(rot?1:0),rot),to=block(seq+1,false,null,{time:targetTime,vhash,prevRef,stateUpdate:update(st,after)});
  const link={kind:"forward",from:from.id,to:to.id,sourceProof:from.proof,destProof:to.proof,toKeyBlock:false,set:{kind:"ordinary",validatorSetHash:vhash,catchainSeqno:cc,signatures:[]}};
  const r=reviewCatchainStateTransition({link,sourceStateProof:proof(st),destinationStateProof:proof(after)});assert.equal(r.classification,"stable_config_catchain_transition_review_only",JSON.stringify(r));assert.equal(r.rotationMatched,rot);assert.equal(r.nextCatchainSeqno,cc+(rot?1:0));assert.equal(r.fullCatchainTransitionVerified,false);
  assert.equal(reviewCatchainStateTransition({link,sourceStateProof:proof(after),destinationStateProof:proof(st)}).classification,"quarantined");
 }
});
