// R2 final: separate historic refund regression from admission payment
// components. No proof of native consensus or permission to move funds.
import {createHash} from "node:crypto";
import {R2_CHECKPOINT,inspectMixedCheckpointRoute,r2ProofFlags} from "./channel-admission-r2-native-links.mjs";
import {readHistoricalReplayBundle,replayHistoricalBundleOffline} from "./channel-admission-r2-historical-bundle.mjs";
import {readNativeRouteArchive} from "./channel-admission-r2-native-archive.mjs";
import {reviewMixedCheckpointComponents} from "./channel-admission-r2-state-simplex.mjs";
import {replayExistingTestnetRefundFixture} from "./channel-admission-r2-existing-native-fixture.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
const need=(x,m)=>{if(!x)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const flags=Object.freeze({...r2ProofFlags,fullCatchainTransitionVerified:false,simplexSessionDerivedFromChain:false,completeNativeConsensusVerified:false,realPaymentEnabled:false,realTradeEnabled:false,productionVerified:false,realOrderCreated:false,maySettle:false,mayReopen:false,mayMigrate:false});
const deny=stage=>Object.freeze({classification:"quarantined_r2_final",stage,decision:"NO_GO",...flags});
const gaps=Object.freeze(["authenticated_raw_checkpoint_proof","full_native_consensus_reference_vectors","key_block_config_transition","active_simplex_session_and_consensus_mode","positive_channel_admission_history","current_chain_finality","independent_live_signer_custody","external_immutable_archive"]);
function height(x){const id=parseLiteBlockId(x,-1),m=/^\(-1,8000000000000000,(\d+)\):[0-9A-F]{64}:[0-9A-F]{64}$/.exec(id);need(m,"MC block");return {seq:Number(m[1]),id}}
// Read bytes from digest-addressed archives, rather than accept caller
// review results. Detect cross-anchor forks even when each route has a
// structurally valid checkpoint and endpoint. Same exact block may recur
// between routes. No structural route alone proves its authenticity.
export function inspectArchivedAnchorSet({directory,historicalArchiveHash,anchors,routes}={}){
 need(hex(historicalArchiveHash)&&Array.isArray(anchors)&&anchors.length>=1&&anchors.length<=2&&Array.isArray(routes)&&routes.length===anchors.length,"exact anchor set");
 const expected=anchors.map(x=>height(x).id).sort();
 need(new Set(expected).size===expected.length&&JSON.stringify(routes.map(x=>height(x.target).id).sort())===JSON.stringify(expected)&&new Set(routes.map(x=>x.archiveHash)).size===routes.length,"anchor substitution");
 let seen=new Map(),bytes=0,links=0;const records=[];
 const bind=x=>{const v=height(x),prior=seen.get(v.seq);need(!prior||prior===v.id,"cross-anchor conflicting block");seen.set(v.seq,v.id)};
 bind(R2_CHECKPOINT);
 for(const r of [...routes].sort((a,b)=>a.target.localeCompare(b.target))){
  const responses=readNativeRouteArchive({directory,archiveHash:r.archiveHash,historicalArchiveHash,target:r.target,mixed:true});
  const route=inspectMixedCheckpointRoute({target:r.target,responses});
  for(const b of responses)bytes+=b.length;links+=route.links;
  need(bytes<=96*1024*1024&&links<=512,"aggregate proof bound");
  for(const part of route.parts)for(const step of part.steps){bind(step.from);bind(step.to)}
  records.push({target:route.target,archiveHash:r.archiveHash,rawHashes:route.rawHashes,links:route.links,responses});
 }
 return {records,distinctBlockHeights:seen.size,totalLinks:links};
}
export function reviewR2FinalEvidence({kind,refundRoot,historicalDirectory,historicalArchiveHash,routeDirectory,routes,trustedConfig}={}){
 let stage="input";
 try{
  // Do not let a real, but different, refund fixture substitute for a
  // ChannelAdmission payment or accept caller-provided success flags.
  if(kind==="existing_refund_regression"){
   need(historicalDirectory===undefined&&historicalArchiveHash===undefined&&routeDirectory===undefined&&routes===undefined&&trustedConfig===undefined,"mixed evidence domains");
   stage="existing_refund";const r=replayExistingTestnetRefundFixture({root:refundRoot});
   need(r.classification==="existing_testnet_refund_components_review_only"&&r.historicalRefundComponentMatched===true,"refund fixture");
   const record={kind,source:r.source,archiveDigest:r.archiveDigest,postStateHash:r.postStateHash};
   return Object.freeze({classification:"r2_existing_refund_regression_only",record,reviewHash:hash(record),existingRefundComponentMatched:true,channelAdmissionPaymentMatched:false,decision:"NO_GO",remainingGaps:[...gaps],...flags});
  }
  need(kind==="channel_admission_history"&&refundRoot===undefined&&hex(historicalArchiveHash),"evidence domain");
  stage="historical";const history=replayHistoricalBundleOffline({directory:historicalDirectory,archiveHash:historicalArchiveHash,trustedConfig});
  need(history.classification==="offline_components_review_only"&&history.offlineComponentsVerified===true,"history");
  const f=readHistoricalReplayBundle({directory:historicalDirectory,archiveHash:historicalArchiveHash}),c=JSON.parse(f["context.json"].toString("utf8"));
  const anchors=[...new Set([c.locators.buyer.masterchainBlock,c.locators.admissionTransaction.masterchainBlock])].sort();
  stage="anchor_set";const set=inspectArchivedAnchorSet({directory:routeDirectory,historicalArchiveHash,anchors,routes});
  stage="native_components";
  for(const r of set.records){const v=reviewMixedCheckpointComponents({target:r.target,responses:r.responses,deriveSessions:true});need(v.classification==="mixed_checkpoint_components_review_only","native components")}
  const record={kind,historicalArchiveHash,evidenceHash:history.evidenceHash,anchors:set.records.map(({responses,...r})=>r),totalLinks:set.totalLinks,distinctBlockHeights:set.distinctBlockHeights};
  return Object.freeze({classification:"r2_admission_components_review_only",record,reviewHash:hash(record),offlineComponentsVerified:true,decision:"NO_GO",remainingGaps:[...gaps],...flags});
 }catch{return deny(stage)}
}
