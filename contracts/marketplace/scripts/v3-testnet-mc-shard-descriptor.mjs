// Verify a TESTNET Masterchain block's original bytes and extract the
// workchain-0 shard head, including split BinTree paths by Vault account.
// This does not authenticate the Masterchain against the trusted checkpoint.
import {Cell,Dictionary} from '@ton/core';
import {createHash} from 'node:crypto';

function parseBlock(id,wc) {
 const m=/^\((-?\d+),([0-9a-f]{16}),(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})$/i.exec(id);
 if(!m||Number(m[1])!==wc||(wc===-1&&m[2].toLowerCase()!=='8000000000000000')||!Number.isSafeInteger(Number(m[3]))||Number(m[3])<1)throw Error('Invalid block identity');
 return {seqno:Number(m[3]),shard:m[2].toLowerCase(),root:m[4].toLowerCase(),file:m[5].toLowerCase()};
}
export function verifyRefundShardDescriptor(bytes,mc,shard,account) {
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
 // Each fork corresponds to one more high-order account-id prefix bit.
 // Never choose a different child based only on a caller-provided shard ID.
 const accountHash=typeof account==="string"&&/^0:[0-9a-f]{64}$/.test(account)
  ?BigInt("0x"+account.slice(2)):null;
 let node=tree,depth=0,prefix=0n;
 for(;;){
  if(node.isExotic)throw Error("Pruned shard descriptor tree");
  const scan=node.beginParse();
  const fork=scan.loadBit();
  if(!fork){
   const marker=1n<<BigInt(63-depth);
   const derived=(prefix<<BigInt(64-depth))|marker;
   if(derived!==BigInt("0x"+target.shard))
    throw Error("Vault account is not in requested Masterchain shard");
   const tag=scan.loadUint(4);
   if(tag!==10&&tag!==11)throw Error("Unsupported shard descriptor tag");
   const seqno=scan.loadUint(32);
   scan.skip(32+64+64); // reg_mc_seqno/start_lt/end_lt
   const root=scan.loadBuffer(32).toString("hex");
   const file=scan.loadBuffer(32).toString("hex");
  