// R2 D: offline backward state paths and Simplex final-vote components.
// This is deliberately not a replacement for native consensus validation.
import {Cell} from "@ton/core";
import {createHash,createPublicKey,verify} from "node:crypto";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {R2_CHECKPOINT,decodeNativePartialProof,r2ProofFlags} from "./channel-admission-r2-native-links.mjs";
import {readR2BlockHeader,deriveR2ForwardValidators,reviewKeyBlockForwardLink,computeMasterchainValidatorHash,selectMasterchainValidators} from "./channel-admission-r2-key-block.mjs";
const need=(x,m)=>{if(!x)throw Error(m)},sha=b=>createHash("sha256").update(b).digest();
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const flags=Object.freeze({...r2ProofFlags,fullCatchainTransitionVerified:false,simplexSessionDerivedFromChain:false,completeNativeConsensusVerified:false});
const deny=stage=>Object.freeze({classification:"quarantined",stage,...flags});
const ordinary=c=>{need(c instanceof Cell&&!c.isExotic,"required path unavailable");return c.beginParse()};
function id(x){
 const canonical=parseLiteBlockId(x,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(canonical);
 need(m&&hex(m[2].toLowerCase())&&hex(m[3].toLowerCase()),"block id");return {canonical,seqno:Number(m[1]),root:m[2].toLowerCase(),file:m[3].toLowerCase()};
}
function merkle(bytes){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=8*1024*1024,"proof bounds");
 const r=Cell.fromBoc(bytes);need(r.length===1&&r[0].isExotic&&r[0].type===3&&r[0].refs.length===1,"Merkle proof");return r[0].refs[0];
}
function rootOfUpdate(update,index){
 need(update instanceof Cell&&update.isExotic&&update.type===4&&update.refs.length===2,"Merkle update required");
 const s=update.beginParse(true);need(s.loadUint(8)===4,"update tag");const hashes=[s.loadBuffer(32),s.loadBuffer(32)],depths=[s.loadUint(16),s.loadUint(16)];s.loadRef();s.loadRef();s.endParse();
 need(update.refs.every((r,i)=>r.hash(0).equals(hashes[i])&&r.depth(0)===depths[i]),"update commitment");
 return hashes[index].toString("hex");
}
function state(header,bytes){
 const root=merkle(bytes),stateHash=rootOfUpdate(header.stateUpdate,1);
 need(root.hash(0).toString("hex")===stateHash,"state root mismatch");
 const s=ordinary(root);need(s.loadUint(32)===0x9023afe2&&s.loadInt(32)===-3,"state network");
 need(s.loadUint(2)===0&&s.loadUint(6)===0&&s.loadInt(32)===-1&&s.loadUintBig(64)===0n,"state shard");
 need(s.loadUint(32)===header.seqno&&s.loadUint(32)===0&&s.loadUint(32)===header.time,"state identity");
 const lt=s.loadUintBig(64),min=s.loadUint(32);need(lt===header.endLt&&min<=header.seqno,"state logical time");
 s.loadRef();need(!s.loadBit(),"split state");s.loadRef();s.loadRef();need(s.loadBit(),"missing MC extra");const extra=ordinary(s.loadRef());s.endParse();
 need(extra.loadUint(16)===0xcc26,"MC state extra");if(extra.loadBit())extra.loadRef();const configAddress=extra.loadBuffer(32).toString("hex"),configRoot=extra.loadRef();const meta=ordinary(extra.loadRef());
 const f=meta.loadUint(16);need(f<=1,"state flags");const validatorSetHash=meta.loadUint(32),catchainSeqno=meta.loadUint(32),nextCatchainUpdated=meta.loadBit();
 const history=meta.loadBit()?meta.loadRef():null,augKey=meta.loadBit(),augLt=meta.loadUintBig(64);
 // Remaining optional metadata is irrelevant to the exact membership path;
 // the authenticated state hash binds it. No claim of full state validation.
 return {stateHash,configAddress,configRootHash:configRoot.hash(0).toString("hex"),validatorSetHash,catchainSeqno,nextCatchainUpdated,history,augKey,augLt};
}
function label(s,n){let len,repeat=null;if(!s.loadBit()){len=0;while(s.loadBit())need(++len<=n,"label")}
 else{if(s.loadBit())repeat=s.loadBit();len=s.loadUint(Math.ceil(Math.log2(n+1)))}
 need(len<=n,"label bound");let out="";for(let i=0;i<len;i++)out+=(repeat===null?s.loadBit():repeat)?"1":"0";return out}
function previous(c,seq){
 need(c,"no old MC blocks");let key=seq.toString(2).padStart(32,"0"),n=32;
 for(;;){
  const s=ordinary(c),l=label(s,n);need(key.startsWith(l),"old block absent");key=key.slice(l.length);n-=l.length;
  if(n===0){
   const augKey=s.loadBit(),maxLt=s.loadUintBig(64),keyBlock=s.loadBit(),endLt=s.loadUintBig(64),seqno=s.loadUint(32),root=s.loadBuffer(32).toString("hex"),file=s.loadBuffer(32).toString("hex");s.endParse();
   need(seqno===seq&&maxLt===endLt&&augKey===keyBlock,"old block leaf");return {keyBlock,endLt,root,file};
  }
  const left=s.loadRef(),right=s.loadRef();s.loadBit();s.loadUintBig(64);s.endParse();
  c=key[0]==="0"?left:right;key=key.slice(1);n--;
 }
}
export function reviewBackwardStateLink({link}={}){
 try{
  need(link?.kind==="backward","backward link");const a=readR2BlockHeader(link.sourceProof,link.from),b=readR2BlockHeader(link.destProof,link.to),target=id(link.to);
  need(a.seqno>b.seqno&&a.time>=b.time&&a.endLt>b.endLt&&b.keyBlock===link.toKeyBlock,"backward header");
  const st=state(a,link.stateProof),row=previous(st.history,b.seqno);
  need(row.keyBlock===b.keyBlock&&row.endLt===b.endLt&&row.root===target.root&&row.file===target.file&&st.augLt>=row.endLt&&(!row.keyBlock||st.augKey),"historical block identity");
  return Object.freeze({classification:"backward_state_component_review_only",source:a.id,target:b.id,sourceStateHash:st.stateHash,oldMcBlockPathMatched:true,sourceCatchainSeqno:st.catchainSeqno,...flags});
 }catch{return deny("backward_state")}
}
// Narrow consecutive-header boundary: previous ExtBlkRef and Merkle state
// commitments must agree. State ValidatorInfo uses cc=0 for its short hash.
// A rotation requires a separately derived next set and remains unsupported.
export function reviewAdjacentCatchain({link,sourceStateProof}={}){
 try{
  const {source:a,dest:b,validators}=deriveR2ForwardValidators(link);
  need(b.seqno===a.seqno+1&&b.catchainSeqno===a.catchainSeqno,"adjacent unchanged catchain only");
  const p=ordinary(b.prevRef),from=id(a.id);need(p.loadUintBig(64)===a.endLt&&p.loadUint(32)===a.seqno&&p.loadBuffer(32).toString("hex")===from.root&&p.loadBuffer(32).toString("hex")===from.file,"previous block");p.endParse();
  const s=state(a,sourceStateProof);
  need(rootOfUpdate(b.stateUpdate,0)===s.stateHash&&s.catchainSeqno===b.catchainSeqno&&!s.nextCatchainUpdated&&s.validatorSetHash===computeMasterchainValidatorHash(0,validators),"catchain state mismatch");
  return Object.freeze({classification:"adjacent_catchain_component_review_only",source:a.id,target:b.id,stateHash:s.stateHash,catchainSeqno:s.catchainSeqno,adjacentStateContinuityMatched:true,...flags});
 }catch{return deny("adjacent_catchain")}
}
// TL constructor IDs are CRC32 of the canonical official declarations.
function crc32(s){let c=0xffffffff;for(const x of Buffer.from(s)){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
const word=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x>>>0);return b};
const tags=Object.freeze(Object.fromEntries(Object.entries({
 block:"tonNode.blockIdExt workchain:int shard:long seqno:int root_hash:int256 file_hash:int256 = tonNode.BlockIdExt",
 ordinary:"consensus.candidateHashDataOrdinary block:tonNode.blockIdExt collated_file_hash:int256 parent:consensus.CandidateParent = consensus.CandidateHashData",
 empty:"consensus.candidateHashDataEmpty block:tonNode.blockIdExt parent:consensus.candidateId = consensus.CandidateHashData",
 parent:"consensus.candidateParent id:consensus.CandidateId = consensus.CandidateParent",
 noParent:"consensus.candidateWithoutParents = consensus.CandidateParent",
 candidateId:"consensus.candidateId slot:int hash:int256 = consensus.CandidateId",
 final:"consensus.simplex.finalizeVote id:consensus.CandidateId = consensus.simplex.UnsignedVote",
 notarize:"consensus.simplex.notarizeVote id:consensus.CandidateId = consensus.simplex.UnsignedVote",
 data:"consensus.dataToSign session_id:int256 data:bytes = consensus.DataToSign"
}).map(([k,v])=>[k,crc32(v)])));
function tlBytes(b){need(b.length<254,"small vote");return Buffer.concat([Buffer.from([b.length]),b,Buffer.alloc((4-(1+b.length)%4)%4)])}
export function simplexFinalVoteBytes({candidate,sessionId,slot,target}={}){
 need(Buffer.isBuffer(candidate)&&candidate.length>=88&&candidate.length<=256&&hex(sessionId)&&Number.isInteger(slot)&&slot>=0&&slot<=0x7fffffff,"candidate bounds");
 let offset=0;const read=n=>{need(offset+n<=candidate.length,"candidate truncated");const r=candidate.subarray(offset,offset+n);offset+=n;return r};
 const u=()=>read(4).readUInt32LE(),tag=u(),b=id(target);
 need(tag===tags.ordinary||tag===tags.empty,"candidate tag");need(u()===tags.block&&u()===0xffffffff&&read(8).readBigUInt64LE()===(1n<<63n)&&u()===b.seqno&&read(32).toString("hex")===b.root&&read(32).toString("hex")===b.file,"candidate block identity");
 const parent=boxed=>{if(boxed)need(u()===tags.candidateId,"candidate id");const prev=u();need(prev<slot&&hex(read(32).toString("hex")),"parent binding")};
 if(tag===tags.ordinary){read(32);const p=u();need(p===tags.parent||p===tags.noParent,"parent tag");if(p===tags.parent)parent(true)}
 else parent(false); // lower-case candidateId is bare
 need(offset===candidate.length,"trailing candidate");
 const vote=Buffer.concat([word(tags.final),word(tags.candidateId),word(slot),sha(candidate)]);
 return Buffer.concat([word(tags.data),Buffer.from(sessionId,"hex"),tlBytes(vote)]);
}
export function reviewSimplexForwardLink({link,expectedSessionId}={}){
 try{
  need(link?.set?.kind==="simplex"&&hex(expectedSessionId)&&link.set.sessionId===expectedSessionId,"external fixture session pin");
  const {dest,validators}=deriveR2ForwardValidators(link),message=simplexFinalVoteBytes({candidate:link.set.candidate,slot:link.set.slot,sessionId:expectedSessionId,target:link.to});
  const map=new Map(),used=new Set();let total=0n,signed=0n;
  for(const v of validators){const w=BigInt(v.weight),node=sha(Buffer.concat([word(0x4813b4c6),Buffer.from(v.publicKey,"hex")])).toString("hex");need(!map.has(node),"duplicate validator");map.set(node,{...v,w});total+=w}
  need(Array.isArray(link.set.signatures)&&link.set.signatures.length>0&&link.set.signatures.length<=1024,"signature count");
  for(const s of link.set.signatures){const v=map.get(s.nodeId);need(v&&!used.has(s.nodeId)&&/^[0-9a-f]{128}$/.test(s.signature),"signature identity");const key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+v.publicKey,"hex"),type:"spki",format:"der"});need(verify(null,message,key,Buffer.from(s.signature,"hex")),"signature");used.add(s.nodeId);signed+=v.w}
  need(3n*signed>2n*total,"weight");
  return Object.freeze({classification:"simplex_final_vote_component_review_only",target:dest.id,sessionId:expectedSessionId,slot:link.set.slot,candidateHash:sha(link.set.candidate).toString("hex"),signedWeight:String(signed),totalWeight:String(total),simplexFinalVoteSignaturesMatched:true,...flags});
 }catch{return deny("simplex_final_vote")}
}
// Mixed proof route: raw TL only, exact fixed checkpoint, no repeated
// identities or conflicting height, explicit source session pins. A back
// link may overshoot the target through a later key block. No full consensus.
export function reviewMixedCheckpointComponents({target,responses,sessionPins=[],deriveSessions=false}={}){
 try{
  const end=id(target),start=id(R2_CHECKPOINT);need(end.seqno>start.seqno&&Array.isArray(responses)&&responses.length>0&&responses.length<=32&&Array.isArray(sessionPins)&&sessionPins.length<=256,"route bounds");
  let current=start.canonical,total=0;const seen=new Map([[start.seqno,start.canonical]]),reviews=[];
  for(let i=0;i<responses.length;i++){
   need(Buffer.isBuffer(responses[i]),"raw response");total+=responses[i].length;need(total<=48*1024*1024,"route bytes");
   const p=decodeNativePartialProof(responses[i]);need(p.from===current,"route gap");
   for(const link of p.steps){
    const t=id(link.to);need(t.seqno>=start.seqno&&!seen.has(t.seqno)&&reviews.length<256,"fork/cycle or bound");seen.set(t.seqno,t.canonical);
    let r;if(link.kind==="backward")r=reviewBackwardStateLink({link});else if(link.set.kind==="ordinary")r=reviewKeyBlockForwardLink({link});else if(deriveSessions){r=reviewDerivedSimplexSession({link})}else{const pins=sessionPins.filter(x=>x?.from===link.from&&x?.to===link.to);need(pins.length===1,"session pin");r=reviewSimplexForwardLink({link,expectedSessionId:pins[0].sessionId})}
    need(r.classification!=="quarantined","invalid link");reviews.push(r);
   }
   current=p.to;const reached=current===end.canonical;need(p.complete===reached&&reached===(i===responses.length-1),"route target");
  }
  return Object.freeze({classification:"mixed_checkpoint_components_review_only",target:end.canonical,links:reviews,...flags});
 }catch{return deny("mixed_route")}
}

// Standard groupNew session preimage from pinned native revision
// 99143587e6babb2e577eadea0fc741cb1b413fab, validator/validator-group.cpp.
// No unsafe rotation overrides, vertical changes or alternate opts accepted.
const standardOptions=Buffer.from("0a5bf2399f172fee5a8e786f55a9d27149d1ed33e6b8e0cc81ef45fa3b8cb8d7","hex");
const groupTag=crc32("validator.groupNew workchain:int shard:long vertical_seqno:int last_key_block_seqno:int catchain_seqno:int config_hash:int256 members:(vector validator.groupMember) = validator.Group");
export function deriveStandardSimplexSessionId(link){
 const {source,dest,validators}=deriveR2ForwardValidators(link);
 need(link.set.kind==="simplex"&&source.seqno===dest.prevKeyBlock,"standard session key block");
 const shard=Buffer.alloc(8);shard.writeBigUInt64LE(1n<<63n);
 const members=validators.map(v=>{const w=Buffer.alloc(8);w.writeBigUInt64LE(BigInt(v.weight));return Buffer.concat([sha(Buffer.concat([word(0x4813b4c6),Buffer.from(v.publicKey,"hex")])),Buffer.from(v.adnlAddress,"hex"),w])});
 return sha(Buffer.concat([word(groupTag),word(-1),shard,word(0),word(source.seqno),word(dest.catchainSeqno),standardOptions,word(members.length),...members])).toString("hex");
}
export function reviewDerivedSimplexSession({link}={}){
 try{
  const sessionId=deriveStandardSimplexSessionId(link);
  const r=reviewSimplexForwardLink({link,expectedSessionId:sessionId});
  need(r.classification==="simplex_final_vote_component_review_only","derived session mismatch");
  return Object.freeze({...r,standardSessionPreimageMatched:true,...flags});
 }catch{return deny("standard_session")}
}
// State-to-state candidate for adjacent blocks under the SAME committed
// validator configuration. A key block changing config needs additional
// independently authenticated config/epoch rules; reject it here.
export function reviewCatchainStateTransition({link,sourceStateProof,destinationStateProof}={}){
 try{
  const {source:a,dest:b,c,cc,vs,validators}=deriveR2ForwardValidators(link);
  need(!b.keyBlock&&b.seqno===a.seqno+1,"adjacent stable config only");
  const p=ordinary(b.prevRef),from=id(a.id);
  need(p.loadUintBig(64)===a.endLt&&p.loadUint(32)===a.seqno&&p.loadBuffer(32).toString("hex")===from.root&&p.loadBuffer(32).toString("hex")===from.file,"previous identity");p.endParse();
  const before=state(a,sourceStateProof),after=state(b,destinationStateProof);
  need(rootOfUpdate(b.stateUpdate,0)===before.stateHash&&before.catchainSeqno===b.catchainSeqno,"state continuity");
  for(const st of [before,after])need(st.configAddress===c.address&&st.configRootHash===c.configRootHash,"state config changed");
  const mcChanged=Math.floor(b.time/cc.mcLifetime)>Math.floor(a.time/cc.mcLifetime),shardChanged=Math.floor(b.time/cc.shardLifetime)>Math.floor(a.time/cc.shardLifetime);
  const next=b.catchainSeqno+(mcChanged?1:0);
  need(next<=0xffffffff&&after.catchainSeqno===next&&after.nextCatchainUpdated===(mcChanged&&shardChanged),"catchain rotation");
  need(before.validatorSetHash===computeMasterchainValidatorHash(0,validators)&&b.time>=vs.since&&b.time<vs.until,"source validator state");
  const nextValidators=selectMasterchainValidators(vs.rows,vs.main,next,cc.shuffle);
  need(after.validatorSetHash===computeMasterchainValidatorHash(0,nextValidators),"next validator state");
  return Object.freeze({classification:"stable_config_catchain_transition_review_only",source:a.id,target:b.id,beforeStateHash:before.stateHash,afterStateHash:after.stateHash,priorCatchainSeqno:b.catchainSeqno,nextCatchainSeqno:next,rotationMatched:mcChanged,...flags});
 }catch{return deny("catchain_state_transition")}
}
