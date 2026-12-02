// Parse authenticated full MC block bytes, never trust RPC shard listings.
import {Cell,Dictionary} from '@ton/core';
import {createHash} from 'node:crypto';
export function verifyRefundShardDescriptor(bytes,mc,shard){
 const m=/^\(-1,8000000000000000,(\d+)\):([a-f0-9]{64}):([a-f0-9]{64})$/i.exec(mc);
 const t=/^\(0,8000000000000000,(\d+)\):([a-f0-9]{64}):([a-f0-9]{64})$/i.exec(shard);
 if(!m||!t||!Buffer.isBuffer(bytes)||bytes.length>32*1024*1024)throw Error('Invalid block identity or bytes');
 if(createHash('sha256').update(bytes).digest('hex')!==m[3].toLowerCase())throw Error('MC file hash mismatch');
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1||roots[0].hash().toString('hex')!==m[2].toLowerCase())throw Error('MC root hash mismatch');
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-3)throw Error('Not testnet block');
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)throw Error('Invalid BlockInfo');
 info.loadUint(32);
 if(info.loadBit())throw Error('Not Masterchain');
 info.skip(7);
 if(info.loadUint(32)!==Number(m[1]))throw Error('MC seqno mismatch');
 b.loadRef();b.loadRef();
 const extra=b.loadRef().beginParse();
 extra.loadRef();extra.loadRef();extra.loadRef();
 extra.skip(512);
 if(!extra.loadBit())throw Error('Missing McBlockExtra');
 const custom=extra.loadRef().beginParse();
 if(custom.loadUint(16)!==0xcca5)throw Error('Invalid McBlockExtra');
 custom.loadBit();
 const dict=custom.loadDict(Dictionary.Keys.Int(32),Dictionary.Values.Cell());
 const tree=dict.get(0);
 if(!tree)return {exactDescriptorMatched:false,maySign:false};
 const leaf=tree.beginParse();
 if(leaf.loadBit())return {exactDescriptorMatched:false,maySign:false};
 const tag=leaf.loadUint(4);
 if(tag!==10&&tag!==11)throw Error('Invalid ShardDescr');
 const seqno=leaf.loadUint(32);leaf.skip(32+64+64);
 const root=leaf.loadBuffer(32).toString('hex'),file=leaf.loadBuffer(32).toString('hex');
 return {masterchainBlock:mc,shardBlock:shard,observedShardSeqno:seqno,exactDescriptorMatched:seqno===Number(t[1])&&root===t[2].toLowerCase()&&file===t[3].toLowerCase(),masterchainProofVerified:false,maySign:false};
}
