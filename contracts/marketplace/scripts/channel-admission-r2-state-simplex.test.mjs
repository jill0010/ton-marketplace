import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {createHash} from "node:crypto";
import {reviewBackwardStateLink,reviewAdjacentCatchain,simplexFinalVoteBytes,reviewSimplexForwardLink,reviewMixedCheckpointComponents} from "./channel-admission-r2-state-simplex.mjs";
const z=beginCell().endCell(),sha=b=>createHash("sha256").update(b).digest(),word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b};
const seq=58834989,now=1700000000;
function proof(c){return beginCell().storeUint(3,8).storeBuffer(c.hash(0)).storeUint(c.depth(0),16).storeRef(c).endCell({exotic:true}).toBoc()}
function update(a,b){return beginCell().storeUint(4,8).storeBuffer(a.hash(0)).storeBuffer(b.hash(0)).storeUint(a.depth(0),16).storeUint(b.depth(0),16).storeRef(a).storeRef(b).endCell({exotic:true})}
function block(n,key,stateUpdate=z){
 const info=beginCell().storeUint(0x9bc7a987,32).storeUint(0,32).storeUint(0,6).storeBit(key).storeBit(false).storeUint(0,8).storeUint(n,32).storeUint(0,32).storeUint(0,2).storeUint(0,6).storeInt(-1,32).storeUint(0,64).storeUint(now+n-seq,32).storeUint(BigInt(n)*10n,64).storeUint(BigInt(n)*10n+1n,64).storeUint(7,32).storeUint(8,32).storeUint(n-1,32).storeUint(seq-2,32).storeRef(z).endCell();
 const root=beginCell().storeUint(0x11ef55aa,32).storeInt(-3,32).storeRef(info).storeRef(z).storeRef(stateUpdate).storeRef(z).endCell();
 return {root,id:"(-1,8000000000000000,"+n+"):"+root.hash().toString("hex").toUpperCase()+":"+sha(root.toBoc()).toString("hex").toUpperCase(),proof:proof(root),n,key};
}
function state(n,old,{file=sha(old.root.toBoc()),root=old.root.hash(),network=-3,cc=8}={}){
 const lt=BigInt(old.n)*10n+1n;
 const leaf=beginCell().storeBit(true).storeBit(false).storeUint(32,6).storeUint(old.n,32).storeBit(old.key).storeUint(lt,64).storeBit(old.key).storeUint(lt,64).storeUint(old.n,32).storeBuffer(root).storeBuffer(file).endCell();
 const meta=beginCell().storeUint(0,16).storeUint(7,32).storeUint(cc,32).storeBit(false).storeBit(true).storeRef(leaf).storeBit(old.key).storeUint(lt,64).storeBit(false).storeBit(false).endCell();
 const extra=beginCell().storeUint(0xcc26,16).storeBit(false).storeBuffer(Buffer.alloc(32,1)).storeRef(z).storeRef(meta).storeCoins(0).storeBit(false).endCell();
 return beginCell().storeUint(0x9023afe2,32).storeInt(network,32).storeUint(0,2).storeUint(0,6).storeInt(-1,32).storeUint(0,64).storeUint(n,32).storeUint(0,32).storeUint(now+n-seq,32).storeUint(BigInt(n)*10n+1n,64).storeUint(n-1,32).storeRef(z).storeBit(false).storeRef(z).storeRef(z).storeBit(true).storeRef(extra).endCell();
}
const deny=r=>{for(const k of ["checkpointToMasterchainVerified","offlineReplayVerified","nativeReplayVerified","historicalPaymentAuthenticated","simplexConsensusVerified","fullCatchainTransitionVerified","simplexSessionDerivedFromChain","completeNativeConsensusVerified","mayBroadcast","maySign","paymentConfirmed"])assert.equal(r[k],false,k)};
test("backward state membership binds Merkle update, exact old MC key, both hashes and key marker",()=>{
 const old=block(seq,true),st=state(seq+2,old),src=block(seq+2,false,update(z,st));
 const link={kind:"backward",from:src.id,to:old.id,sourceProof:src.proof,destProof:old.proof,stateProof:proof(st),toKeyBlock:true};
 const r=reviewBackwardStateLink({link});assert.equal(r.classification,"backward_state_component_review_only",JSON.stringify(r));assert.equal(r.oldMcBlockPathMatched,true);deny(r);
 for(const patch of [{stateProof:proof(z)},{toKeyBlock:false},{destProof:src.proof},{kind:"forward"}]){const v=reviewBackwardStateLink({link:{...link,...patch}});assert.equal(v.classification,"quarantined");deny(v)}
 for(const opts of [{file:Buffer.alloc(32,1)},{root:Buffer.alloc(32,1)},{network:-239}]){
  const s=state(seq+2,old,opts),b=block(seq+2,false,update(z,s));assert.equal(reviewBackwardStateLink({link:{...link,from:b.id,sourceProof:b.proof,stateProof:proof(s)}}).classification,"quarantined");
 }
});
test("unsupported/missing adjacent state, session or checkpoint evidence never promotes",()=>{
 for(const r of [reviewAdjacentCatchain({}),reviewSimplexForwardLink({}),reviewMixedCheckpointComponents({target:block(seq,true).id,responses:[]})]){assert.equal(r.classification,"quarantined");deny(r)}
 assert.throws(()=>simplexFinalVoteBytes({candidate:Buffer.alloc(100),sessionId:"1".repeat(64),slot:5,target:block(seq,true).id}));
});
