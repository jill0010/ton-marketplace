// Verify a TESTNET Masterchain block's original bytes and extract the
// workchain-0 shard head. Fail closed on split/merge trees or absent data.
// This does not authenticate the Masterchain against the trusted checkpoint.
import {Cell,Dictionary} from '@ton/core';
import {createHash} from 'node:crypto';

function parseBlock(id,wc) {
 const m=/^\((-?\d+),([0-9a-f]{16}),(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})$/i.exec(id);
 if(!m||Number(m[1])!==wc||m[2].toLowerCase()!=='8000000000000000'||!Number.isSafeInteger(Number(m[3])))throw Error('Invalid block identity');
 return {seqno:Number(m[3]),root:m[4].toLowerCase(),file:m[5].toLowerCase()};
}
export function verifyRefundShardDescriptor(bytes,mc,shard) {
 const m=parseBlock(mc,-1),target=parseBlock(shard,0);
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>32*1024*1024)throw Error('Invalid block bytes');
 if(createHash('sha256').update(bytes).digest('hex')!==m.file)throw Error('Masterchain file hash mismatch');
 const cells=Cell.fromBoc(bytes);
 if(cells.length!==1||cells[0].hash().toString('hex')!==m.root)throw Error('Masterchain root hash mismatch');
 const b=cells[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-3)throw Error('Not a TESTNET block');
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)throw Error('Invalid BlockInfo');
 info.loadUint(32); // version
 if(info.loadBit())throw Error('Not a Masterchain block');
 info.skip(7); // flag bits before flags:uint8
 const flags=info.loadUint(8);
 if(flags>1||info.loadUint(32)!==m.seqno)throw Error('Invalid MC seqno/flags');
 b.loadRef();b.loadRef();
 const extra=b.loadRef().beginParse();
 extra.loadRef();extra.loadRef();extra.loadRef();
 extra.skip(512); // rand_seed & created_by
 if(!extra.loadBit())throw Error('Missing McBlockExtra');
 const custom=extra.loadRef().beginParse();
 if(custom.loadUint(16)!==0xcca5)throw Error('Not McBlockExtra');
 custom.loadBit(); // key_block
 // ShardHashes = HashmapE 32 ^(BinTree ShardDescr). The value is a
 // reference to a BinTree root, so use dictionary's Cell value codec.
 const dict=custom.loadDict(Dictionary.Keys.Int(32),Dictionary.Values.Cell());
 const tree=dict.get(0);
 if(!tree)throw Error('Missing workchain-0 shard tree');
 const leaf=tree.beginParse();
 if(leaf.loadBit())throw Error('Shard tree is split/merged; cannot infer a single shard descriptor');
 // A split/merge shard tree has multiple leaves and requires the account
 // prefix to select its own leaf; a single-tree shortcut is review-only.
 const desc=tree.beginParse();desc.loadBit();
 const tag=desc.loadUint(4);
 if(tag!==10&&tag!==11)throw Error('Unsupported shard descriptor tag');
 const seqno=desc.loadUint(32);
 desc.skip(32+64+64); // reg_mc_seqno/start_lt/end_lt
 const root=desc.loadBuffer(32).toString('hex'),file=desc.loadBuffer(32).toString('hex');
 return {masterchainBlock:mc,shardBlock:shard,observedShardSeqno:seqno,
  exactDescriptorMatched:seqno===target.seqno&&root===target.root&&file===target.file,
  masterchainProofVerified:false,maySign:false};
}
