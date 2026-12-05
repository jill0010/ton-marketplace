// Authenticate the original TESTNET Masterchain block BOC and select the
// workchain-0 shard descriptor matching an exact Vault account prefix.
// This is a block/descriptor component, NOT a checkpoint-to-MC proof.
import {Cell,Dictionary} from '@ton/core';
import {createHash} from 'node:crypto';

function parseBlock(id,wc) {
 const m=/^\((-?\d+),([0-9a-f]{16}),(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})$/i.exec(id);
 if(!m||Number(m[1])!==wc||!Number.isSafeInteger(Number(m[3]))||
    Number(m[3])<1||(wc===-1&&m[2].toLowerCase()!=='8000000000000000'))
  throw Error('Invalid block identity');
 return {seqno:Number(m[3]),shard:m[2].toLowerCase(),
  root:m[4].toLowerCase(),file:m[5].toLowerCase()};
}

export function verifyNetworkShardDescriptor(bytes,mc,shard,account,networkGlobalId) {
 if(![-3,-239].includes(networkGlobalId))
  throw Error("Unsupported shard descriptor network");
 const m=parseBlock(mc,-1),target=parseBlock(shard,0);
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>32*1024*1024)
  throw Error('Invalid block bytes');
 if(createHash('sha256').update(bytes).digest('hex')!==m.file)
  throw Error('Masterchain file hash mismatch');
 const cells=Cell.fromBoc(bytes);
 if(cells.length!==1||cells[0].hash().toString('hex')!==m.root)
  throw Error('Masterchain root hash mismatch');
 const b=cells[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==networkGlobalId)
  throw Error('Masterchain block network mismatch');
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)throw Error('Invalid BlockInfo');
 info.loadUint(32);
 if(info.loadBit())throw Error('Not a Masterchain block');
 info.skip(7);
 const flags=info.loadUint(8);
 if(flags>1||info.loadUint(32)!==m.seqno)throw Error('Invalid MC seqno/flags');
 b.loadRef();b.loadRef();
 const extra=b.loadRef().beginParse();
 // BlockExtra has an implicit TL-B constructor tag (CRC32).
 if(extra.loadUint(32)!==0x4a33f6fd)throw Error('Invalid BlockExtra constructor');
 extra.loadRef();extra.loadRef();extra.loadRef();
 extra.skip(512);
 if(!extra.loadBit())throw Error('Missing McBlockExtra');
 const custom=extra.loadRef().beginParse();
 if(custom.loadUint(16)!==0xcca5)throw Error('Not McBlockExtra');
 custom.loadBit();
 const dict=custom.loadDict(Dictionary.Keys.Int(32),Dictionary.Values.Cell());
 const tree=dict.get(0);
 if(!tree)throw Error('Missing workchain-0 shard tree');
 // TON ShardHashes BinTree forks follow high-order bits of account ID;
 // a shard-ID-only selection can accidentally authenticate another shard.
 const accountHash=typeof account==='string'&&/^0:[0-9a-f]{64}$/.test(account)
  ?BigInt('0x'+account.slice(2)):null;
 let node=tree,depth=0,prefix=0n;
 for(;;){
  if(node.isExotic)throw Error('Pruned shard descriptor tree');
  const scan=node.beginParse();
  if(!scan.loadBit()){
   const marker=1n<<BigInt(63-depth);
   const derived=(prefix<<BigInt(64-depth))|marker;
   if(derived!==BigInt('0x'+target.shard))
    throw Error('Vault account is not in requested Masterchain shard');
   const tag=scan.loadUint(4);
   if(tag!==10&&tag!==11)throw Error('Unsupported shard descriptor tag');
   const seqno=scan.loadUint(32);
   scan.skip(32+64+64);
   const root=scan.loadBuffer(32).toString('hex');
   const file=scan.loadBuffer(32).toString('hex');
   return {masterchainBlock:mc,shardBlock:shard,observedShardSeqno:seqno,
    matchedAccount:account??null,selectedShardDepth:depth,
    exactDescriptorMatched:seqno===target.seqno&&root===target.root&&file===target.file,
    masterchainProofVerified:false,maySign:false};
  }
  if(accountHash===null)throw Error('Split shard tree requires pinned Vault account');
  if(depth>=60)throw Error('Shard tree depth beyond TON shard prefix limit');
  const left=scan.loadRef(),right=scan.loadRef();scan.endParse();
  const side=(accountHash>>BigInt(255-depth))&1n;
  prefix=(prefix<<1n)|side;
  node=side===0n?left:right;
  depth++;
 }
}

// Preserve the original S08 Testnet entrypoint and its -3 network pin.
export function verifyRefundShardDescriptor(bytes,mc,shard,account){
 return verifyNetworkShardDescriptor(bytes,mc,shard,account,-3);
}
