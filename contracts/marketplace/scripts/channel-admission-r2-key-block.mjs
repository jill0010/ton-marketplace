// R2 C: derive ordinary Masterchain validator set from the exact source
// key-block Merkle proof, not an external validator list. Component only.
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {inspectOrdinaryForwardLink,inspectCheckpointRoute,r2ProofFlags} from "./channel-admission-r2-native-links.mjs";
const need=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const nz=x=>hex(x)&&!/^0+$/.test(x);
const u32=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const maxWeight=1n<<61n;
const flags=Object.freeze({...r2ProofFlags,fullCatchainTransitionVerified:false});
const deny=stage=>Object.freeze({classification:"quarantined",stage,...flags});
function block(id){
 const canonical=parseLiteBlockId(id,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(canonical);
 need(m&&nz(m[2].toLowerCase())&&nz(m[3].toLowerCase()),"block id");
 return {canonical,seqno:Number(m[1]),rootHash:m[2].toLowerCase()};
}
function ordinary(c){need(c instanceof Cell&&!c.isExotic,"required proof path pruned");return c.beginParse()}
export function readR2BlockHeader(bytes,id){
 const b=block(id);need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=8*1024*1024,"proof bound");
 const roots=Cell.fromBoc(bytes);need(roots.length===1&&roots[0].type===3&&roots[0].isExotic&&roots[0].refs.length===1,"MerkleProof");
 const root=roots[0].refs[0];need(root.hash(0).toString("hex")===b.rootHash,"root mismatch");
 const s=ordinary(root);need(s.loadUint(32)===0x11ef55aa&&s.loadInt(32)===-3,"network");
 const i=ordinary(s.loadRef());need(i.loadUint(32)===0x9bc7a987,"BlockInfo");i.loadUint(32);
 need(i.loadUint(6)===0,"Masterchain flags");const keyBlock=i.loadBit();need(!i.loadBit(),"unsupported vertical transition");
 const f=i.loadUint(8),seqno=i.loadUint(32),vert=i.loadUint(32);
 need(f<=1&&seqno===b.seqno&&vert===0,"header identity");
 need(i.loadUint(2)===0&&i.loadUint(6)===0&&i.loadInt(32)===-1&&i.loadUintBig(64)===0n,"Masterchain shard");
 const time=i.loadUint(32),start=i.loadUintBig(64),end=i.loadUintBig(64),validatorSetHash=i.loadUint(32),catchainSeqno=i.loadUint(32),minRef=i.loadUint(32),prevKeyBlock=i.loadUint(32);
 need(time>0&&start<end&&minRef<=seqno&&prevKeyBlock<seqno,"header range");
 if(f===1){need(i.loadUint(8)===0xc4,"software version");i.skip(32+64)}
 const prevRef=i.loadRef();i.endParse();s.loadRef();const stateUpdate=s.loadRef();const extra=s.loadRef();s.endParse();
 return {id:b.canonical,seqno,time,keyBlock,validatorSetHash,catchainSeqno,prevKeyBlock,extra,stateUpdate,prevRef,startLt:start,endLt:end};
}
// Exact dictionary-path reader. A label mismatch proves absence; an exotic
// node on the requested path is unknown and must never trigger fallback.
function edge(s,bits){
 let len,repeated=null;
 if(!s.loadBit()){len=0;while(s.loadBit()){need(++len<=bits,"dictionary label")}}
 else{if(s.loadBit())repeated=s.loadBit();len=s.loadUint(Math.ceil(Math.log2(bits+1)))}
 need(len<=bits,"dictionary length");let label="";
 for(let i=0;i<len;i++)label+=(repeated===null?s.loadBit():repeated)?"1":"0";
 return label;
}
function lookup(c,key,bits){
 const s=ordinary(c),l=edge(s,bits);
 if(key.slice(0,l.length)!==l)return null;
 const rest=key.slice(l.length);if(!rest.length){const v=s.loadRef();s.endParse();return v}
 const left=s.loadRef(),right=s.loadRef();s.endParse();return lookup(rest[0]==="0"?left:right,rest.slice(1),bits-l.length-1);
}
function skipCurrency(s){s.loadCoins();if(s.loadBit())s.loadRef()}
function configOf(header){
 need(header.keyBlock,"not a key block");
 const s=ordinary(header.extra);need(s.loadUint(32)===0x4a33f6fd,"BlockExtra");
 s.loadRef();s.loadRef();s.loadRef();s.skip(512);need(s.loadBit(),"no McBlockExtra");const m=ordinary(s.loadRef());s.endParse();
 need(m.loadUint(16)===0xcca5&&m.loadBit(),"not key extra");
 if(m.loadBit())m.loadRef(); // ShardHashes
 if(m.loadBit())m.loadRef(); // ShardFees augmented root
 skipCurrency(m);skipCurrency(m); // augmentation
 m.loadRef();const address=m.loadBuffer(32).toString("hex"),config=m.loadRef();m.endParse();need(nz(address),"config address");
 const get=n=>lookup(config,n.toString(2).padStart(32,"0"),32);
 const catchain=get(28),temporary=get(35),validators=temporary??get(34);
 need(catchain&&validators,"missing validator config");
 return {address,configRootHash:config.hash(0).toString("hex"),validatorParam:temporary?35:34,catchain,validators};
}
function parseCatchain(c){
 const s=ordinary(c),tag=s.loadUint(8);need(tag===0xc1||tag===0xc2,"catchain config");
 let shuffle=false;if(tag===0xc2){need(s.loadUint(7)===0,"catchain flags");shuffle=s.loadBit()}
 const mcLifetime=s.loadUint(32),shardLifetime=s.loadUint(32),validatorLifetime=s.loadUint(32),shardCount=s.loadUint(32);s.endParse();
 need(mcLifetime>0&&shardLifetime>0&&validatorLifetime>0&&shardCount>0,"catchain bounds");return {shuffle,mcLifetime,shardLifetime,validatorLifetime,shardCount};
}
function validator(s){
 const tag=s.loadUint(8);need((tag===0x53||tag===0x73)&&s.loadUint(32)===0x8e81278a,"validator descriptor");
 const publicKey=s.loadBuffer(32).toString("hex"),weight=s.loadUintBig(64),adnlAddress=tag===0x73?s.loadBuffer(32).toString("hex"):"0".repeat(64);s.endParse();need(nz(publicKey)&&weight>0n&&weight<=maxWeight,"validator key/weight");return {publicKey,weight:String(weight),adnlAddress};
}
function parseValidators(c){
 const s=ordinary(c),tag=s.loadUint(8);need(tag===0x11||tag===0x12,"validator set constructor");
 const since=s.loadUint(32),until=s.loadUint(32),total=s.loadUint(16),main=s.loadUint(16);
 need(since<until&&total>0&&total<=1024&&main>0&&main<=total,"validator set bounds");
 const declared=tag===0x12?s.loadUintBig(64):null,rows=[];
 const walk=(s,bits,prefix)=>{
  const l=edge(s,bits);bits-=l.length;prefix+=l;
  if(bits===0){need(rows.length<total&&Number.parseInt(prefix,2)===rows.length,"validator index");rows.push(validator(s));return}
  const left=s.loadRef(),right=s.loadRef();s.endParse();walk(ordinary(left),bits-1,prefix+"0");walk(ordinary(right),bits-1,prefix+"1");
 };
 if(tag===0x12){need(s.loadBit(),"empty validators");const d=s.loadRef();s.endParse();walk(ordinary(d),16,"")}else walk(s,16,"");
 const weight=rows.reduce((n,x)=>n+BigInt(x.weight),0n);
 need(rows.length===total&&weight<=maxWeight&&(declared===null||declared===weight)&&new Set(rows.map(x=>x.publicKey)).size===total,"validator set integrity");
 return {since,until,total,main,rows};
}
// Native MC shuffle: SHA512 of 256-bit incrementing seed, shard, workchain,
// catchain, all big-endian; multiply-high range selection, inside-out shuffle.
export function selectMasterchainValidators(rows,main,cc,shuffle){
 need(Array.isArray(rows)&&rows.length<=1024&&Number.isInteger(main)&&main>0&&main<=rows.length&&u32(cc)&&typeof shuffle==="boolean","selection");
 if(!shuffle)return rows.slice(0,main);
 const seed=Buffer.alloc(48);seed.writeBigUInt64BE(1n<<63n,32);seed.writeInt32BE(-1,40);seed.writeUInt32BE(cc,44);
 let words=Buffer.alloc(0),offset=0;
 const next=()=>{if(offset===words.length){words=createHash("sha512").update(seed).digest();offset=0;for(let i=31;i>=0;i--){seed[i]=(seed[i]+1)&255;if(seed[i])break}}
 const v=words.readBigUInt64BE(offset);offset+=8;return v};
 const indexes=[];for(let i=0;i<main;i++){const j=Number(BigInt(i+1)*next()>>64n);indexes[i]=indexes[j];indexes[j]=i}
 return indexes.map(i=>rows[i]);
}
function crc32c(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0x82f63b78:0)}return (c^0xffffffff)>>>0}
const word=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x>>>0);return b};
export function computeMasterchainValidatorHash(cc,rows){
 need(u32(cc)&&Array.isArray(rows)&&rows.length>0&&rows.length<=1024,"hash inputs");
 return crc32c(Buffer.concat([word(-1877581587),word(cc),word(rows.length),...rows.map(v=>{
  need(nz(v.publicKey)&&hex(v.adnlAddress)&&/^[1-9][0-9]{0,19}$/.test(v.weight)&&BigInt(v.weight)<=maxWeight,"hash validator");
  const w=Buffer.alloc(8);w.writeBigUInt64LE(BigInt(v.weight));return Buffer.concat([Buffer.from(v.publicKey,"hex"),w,Buffer.from(v.adnlAddress,"hex")]);
 })]));
}
export function deriveR2ForwardValidators(link){
 need(link?.kind==="forward"&&["ordinary","simplex"].includes(link.set?.kind),"forward signature set");
 const source=readR2BlockHeader(link.sourceProof,link.from),dest=readR2BlockHeader(link.destProof,link.to);
 need(source.keyBlock&&dest.keyBlock===link.toKeyBlock&&source.seqno<dest.seqno&&dest.prevKeyBlock===source.seqno&&dest.time>=source.time,"key-block continuity");
 const c=configOf(source),cc=parseCatchain(c.catchain),vs=parseValidators(c.validators);
 need(dest.time>=vs.since&&dest.time<vs.until&&dest.catchainSeqno>=source.catchainSeqno&&dest.catchainSeqno===link.set.catchainSeqno,"catchain/validator period");
 const validators=selectMasterchainValidators(vs.rows,vs.main,dest.catchainSeqno,cc.shuffle);
 const validatorSetHash=computeMasterchainValidatorHash(dest.catchainSeqno,validators);
 need(validatorSetHash===dest.validatorSetHash&&validatorSetHash===link.set.validatorSetHash,"derived validator hash mismatch");
 return {source,dest,c,cc,vs,validators,validatorSetHash};
}
export function reviewKeyBlockForwardLink({link}={}){
 try{
  need(link?.set?.kind==="ordinary","ordinary forward only");
  const {source,dest,c,cc,validators,validatorSetHash}=deriveR2ForwardValidators(link);
  const r=inspectOrdinaryForwardLink({link,trustedSet:{fixtureOnly:true,from:link.from,to:link.to,validatorSetHash,catchainSeqno:dest.catchainSeqno,validators}});
  need(r.fixtureSignatureWeightVerified===true,"signatures");
  return Object.freeze({classification:"key_block_config_component_review_only",source:source.id,target:dest.id,configRootHash:c.configRootHash,validatorParam:c.validatorParam,validatorCount:validators.length,validatorSetHash,catchainSeqno:dest.catchainSeqno,catchainLifetime:cc.mcLifetime,shuffle:cc.shuffle,signedWeight:r.signedWeight,totalWeight:r.totalWeight,sourceConfigPathMatched:true,validatorSelectionMatched:true,catchainHeaderMatched:true,...flags});
 }catch{return deny("forward_component")}
}
// All links must independently derive the source config; no external validator
// set input. A partial-proof route starts at the hardcoded checkpoint.
// Still NOT full native consensus verification (no backward/Simplex/state links).
export function reviewKeyBlockCheckpointRoute({target,responses}={}){
 try{
  const route=inspectCheckpointRoute({target,responses});
  const reviews=route.parts.flatMap(p=>p.steps).map(link=>reviewKeyBlockForwardLink({link}));
  need(reviews.length>0&&reviews.every(x=>x.classification==="key_block_config_component_review_only"),"link component");
  return Object.freeze({classification:"checkpoint_config_components_review_only",target:route.target,links:reviews,...flags});
 }catch{return deny("checkpoint_config_route")}
}
