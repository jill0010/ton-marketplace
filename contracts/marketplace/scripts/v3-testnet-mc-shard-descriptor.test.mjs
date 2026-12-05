import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {beginCell,Dictionary} from '@ton/core';
import {verifyRefundShardDescriptor,verifyNetworkShardDescriptor} from './v3-testnet-mc-shard-descriptor.mjs';

const zero=beginCell().endCell();
const root='11'.repeat(32),file='22'.repeat(32);
const seqno=321,mcseq=555;
function leaf(seq) {
 return beginCell().storeBit(false).storeUint(10,4).storeUint(seq,32)
  .storeUint(0,32).storeUint(0n,64).storeUint(0n,64)
  .storeBuffer(Buffer.from(root,'hex')).storeBuffer(Buffer.from(file,'hex')).endCell();
}
function masterchain(tree,networkGlobalId=-3){
 const d=Dictionary.empty(Dictionary.Keys.Int(32),Dictionary.Values.Cell());
 d.set(0,tree);
 const custom=beginCell().storeUint(0xcca5,16).storeBit(false).storeDict(d).endCell();
 const extra=beginCell().storeUint(0x4a33f6fd,32).storeRef(zero).storeRef(zero).storeRef(zero)
  .storeBuffer(Buffer.alloc(64)).storeBit(true).storeRef(custom).endCell();
 const info=beginCell().storeUint(0x9bc7a987,32).storeUint(0,32)
  .storeBit(false).storeUint(0,7).storeUint(0,8)
  .storeUint(mcseq,32).endCell();
 const mc=beginCell().storeUint(0x11ef55aa,32).storeInt(networkGlobalId,32)
  .storeRef(info).storeRef(zero).storeRef(zero).storeRef(extra).endCell();
 const bytes=mc.toBoc();
 return {bytes,identity:'(-1,8000000000000000,'+mcseq+'):'+mc.hash().toString('hex')+':'+createHash('sha256').update(bytes).digest('hex')};
}
function shard(prefix){return '(0,'+prefix+','+seqno+'):'+root+':'+file;}
test('split Masterchain shard tree chooses exact Vault account prefix',()=>{
 const {bytes,identity}=masterchain(beginCell().storeBit(true)
  .storeRef(leaf(seqno)).storeRef(leaf(seqno)).endCell());
 const left='0:'+'10'.repeat(32),right='0:'+'90'.repeat(32);
 const l=verifyRefundShardDescriptor(bytes,identity,shard('4000000000000000'),left);
 assert.equal(l.exactDescriptorMatched,true);
 assert.equal(l.selectedShardDepth,1);
 const r=verifyRefundShardDescriptor(bytes,identity,shard('c000000000000000'),right);
 assert.equal(r.exactDescriptorMatched,true);
 assert.throws(()=>verifyRefundShardDescriptor(bytes,identity,shard('4000000000000000'),right),/not in requested/);
 assert.throws(()=>verifyRefundShardDescriptor(bytes,identity,shard('4000000000000000')),/requires pinned/);
 const mismatch=verifyRefundShardDescriptor(bytes,identity,shard('4000000000000000').replace(root,'ff'.repeat(32)),left);
 assert.equal(mismatch.exactDescriptorMatched,false);
 assert.equal(mismatch.maySign,false);
});
test('single shard tree still verifies exact Masterchain file/root',()=>{
 const {bytes,identity}=masterchain(leaf(seqno));
 assert.equal(verifyRefundShardDescriptor(bytes,identity,shard('8000000000000000')).exactDescriptorMatched,true);
 assert.throws(()=>verifyRefundShardDescriptor(bytes,identity.replace(/:[a-f0-9]{64}$/i,':'+ 'ff'.repeat(32)),shard('8000000000000000')),/file hash mismatch/);
});

test('S09 Mainnet MC block authenticates exact Vault shard tree, rejecting Testnet mixing',()=>{
 const left='0:'+'10'.repeat(32),right='0:'+'90'.repeat(32);
 const {bytes,identity}=masterchain(beginCell().storeBit(true)
  .storeRef(leaf(seqno)).storeRef(leaf(seqno)).endCell(),-239);
 const leftShard=shard('4000000000000000');
 const matched=verifyNetworkShardDescriptor(bytes,identity,leftShard,left,-239);
 assert.equal(matched.exactDescriptorMatched,true);
 assert.equal(matched.matchedAccount,left);
 assert.equal(matched.masterchainProofVerified,false);
 assert.equal(matched.maySign,false);
 assert.throws(()=>verifyNetworkShardDescriptor(bytes,identity,leftShard,left,-3),/network mismatch/);
 assert.throws(()=>verifyRefundShardDescriptor(bytes,identity,leftShard,left),/network mismatch/);
 assert.throws(()=>verifyNetworkShardDescriptor(bytes,identity,leftShard,right,-239),/not in requested/);
 assert.throws(()=>verifyNetworkShardDescriptor(bytes,identity,leftShard,left,0),/Unsupported shard descriptor network/);
});
