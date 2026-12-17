// Content addressed raw proof route archive; no external immutability claim.
import {createHash} from "node:crypto";
import {lstatSync,fstatSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,mkdtempSync,renameSync,rmSync,readdirSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectCheckpointRoute,collectCheckpointRoute,inspectMixedCheckpointRoute,collectMixedCheckpointRoute,inspectOrdinaryForwardLink,R2_CHECKPOINT,r2ProofFlags} from "./channel-admission-r2-native-links.mjs";
import {readHistoricalReplayBundle,replayHistoricalBundleOffline} from "./channel-admission-r2-historical-bundle.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {reviewMixedCheckpointComponents} from "./channel-admission-r2-state-simplex.mjs";
const need=(x,m)=>{if(!x)throw Error(m)},hash=b=>createHash("sha256").update(b).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const blocked=stage=>Object.freeze({classification:"quarantined",stage,...r2ProofFlags});
function dir(d){need(typeof d==="string"&&isAbsolute(d),"absolute directory");const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private directory")}
function sync(p){const f=openSync(p,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function read(p,max){const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(f);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=max,"unsafe file");const b=readFileSync(f);need(b.length===s.size&&fstatSync(f).size===s.size,"file changed");return b}finally{closeSync(f)}}
const name=i=>"part-"+String(i).padStart(3,"0")+".tl";
function manifest(historicalArchiveHash,target,responses,mixed=false){
 need(hex(historicalArchiveHash),"historical bundle digest");const route=(mixed?inspectMixedCheckpointRoute:inspectCheckpointRoute)({target,responses});
 return Buffer.from(JSON.stringify({schemaVersion:mixed?2:1,networkGlobalId:-3,checkpoint:R2_CHECKPOINT,historicalArchiveHash,target:route.target,files:responses.map((b,i)=>({name:name(i),bytes:b.length,sha256:hash(b)}))}));
}
export function readNativeRouteArchive({directory,archiveHash,historicalArchiveHash,target,mixed=false}={}){
 dir(directory);need(hex(archiveHash),"archive hash");const d=join(directory,archiveHash);dir(d);
 const m=read(join(d,"manifest.json"),16384);need(hash(m)===archiveHash,"manifest mismatch");
 const x=JSON.parse(m.toString("utf8"));need(x?.schemaVersion===(mixed?2:1)&&x.networkGlobalId===-3&&x.checkpoint===R2_CHECKPOINT&&x.historicalArchiveHash===historicalArchiveHash&&x.target===parseLiteBlockId(target,-1)&&Array.isArray(x.files)&&x.files.length>0&&x.files.length<=32,"archive identity");
 need(JSON.stringify(readdirSync(d).sort())===JSON.stringify(["manifest.json",...x.files.map((_,i)=>name(i))].sort()),"file inventory");
 let total=0;const responses=x.files.map((_,i)=>{const b=read(join(d,name(i)),16*1024*1024);total+=b.length;need(total<=48*1024*1024,"archive bound");return b});
 need(m.equals(manifest(historicalArchiveHash,target,responses,mixed)),"archive digest mismatch");return responses;
}
export function archiveNativeRoute({directory,historicalArchiveHash,target,responses,expectedArchiveHash,mixed=false}={}){
 dir(directory);const m=manifest(historicalArchiveHash,target,responses,mixed),archiveHash=hash(m);need(expectedArchiveHash===undefined||expectedArchiveHash===archiveHash,"restore mismatch");
 const temp=mkdtempSync(join(directory,".route-"));
 try{
  for(const [n,b] of [["manifest.json",m],...responses.map((b,i)=>[name(i),b])]){const p=join(temp,n);writeFileSync(p,b,{flag:"wx",mode:0o600});sync(p)}
  sync(temp);try{renameSync(temp,join(directory,archiveHash));sync(directory)}catch(e){if(!["EEXIST","ENOTEMPTY"].includes(e?.code))throw e}
  readNativeRouteArchive({directory,archiveHash,historicalArchiveHash,target,mixed});return Object.freeze({archiveHash,integrityMatched:true,...r2ProofFlags});
 }finally{rmSync(temp,{recursive:true,force:true})}
}
export async function captureNativeRouteOnce({directory,historicalArchiveHash,target,readRaw}={}){
 try{dir(directory);need(hex(historicalArchiveHash),"history digest");const responses=await collectCheckpointRoute({target,readRaw});return archiveNativeRoute({directory,historicalArchiveHash,target,responses})}catch{return blocked("capture")}
}
// Requires separate route for each distinct historical MC anchor, exactly
// bound to the historical bundle. Even all ordinary fixture signatures
// passing does NOT prove validator configuration ancestry or consensus.
export function reviewNativeHistoricalComponents({historicalDirectory,historicalArchiveHash,routeDirectory,routes,trustedConfig,trustedSets}={}){
 let stage="historical";
 try{
  const historical=replayHistoricalBundleOffline({directory:historicalDirectory,archiveHash:historicalArchiveHash,trustedConfig});
  need(historical.offlineComponentsVerified===true,"history component");
  const files=readHistoricalReplayBundle({directory:historicalDirectory,archiveHash:historicalArchiveHash}),c=JSON.parse(files["context.json"].toString("utf8"));
  const targets=[...new Set([c.locators.buyer.masterchainBlock,c.locators.admissionTransaction.masterchainBlock])].sort();
  stage="routes";need(Array.isArray(routes)&&routes.length===targets.length&&Array.isArray(trustedSets)&&trustedSets.length<=256,"route set");
  need(JSON.stringify(routes.map(x=>x.target).sort())===JSON.stringify(targets),"anchor set");
  let verified=0;
  for(const r of routes){
   const responses=readNativeRouteArchive({directory:routeDirectory,archiveHash:r.archiveHash,historicalArchiveHash,target:r.target}),route=inspectCheckpointRoute({target:r.target,responses});
   stage="validator_components";
   for(const link of route.parts.flatMap(p=>p.steps)){
    const sets=trustedSets.filter(s=>s.from===link.from&&s.to===link.to);need(sets.length===1,"exact external set");
    const v=inspectOrdinaryForwardLink({link,trustedSet:sets[0]});need(v.fixtureSignatureWeightVerified===true,"signature component");verified++;
   }
  }
  return Object.freeze({classification:"offline_native_components_review_only",historicalArchiveHash,verifiedFixtureLinks:verified,offlineComponentsVerified:true,...r2ProofFlags});
 }catch{return blocked(stage)}
}

export async function captureMixedNativeRouteOnce({directory,historicalArchiveHash,target,readRaw}={}){
 try{dir(directory);need(hex(historicalArchiveHash),"history digest");const responses=await collectMixedCheckpointRoute({target,readRaw});return archiveNativeRoute({directory,historicalArchiveHash,target,responses,mixed:true})}catch{return blocked("mixed_capture")}
}
export function restoreMixedNativeRoute({sourceDirectory,destinationDirectory,historicalArchiveHash,target,archiveHash}={}){
 dir(sourceDirectory);dir(destinationDirectory);const a=lstatSync(sourceDirectory),b=lstatSync(destinationDirectory);need(a.dev!==b.dev||a.ino!==b.ino,"distinct directories");
 const responses=readNativeRouteArchive({directory:sourceDirectory,archiveHash,historicalArchiveHash,target,mixed:true});
 return archiveNativeRoute({directory:destinationDirectory,historicalArchiveHash,target,responses,expectedArchiveHash:archiveHash,mixed:true});
}
export function reviewMixedHistoricalArchive({historicalDirectory,historicalArchiveHash,routeDirectory,routes,trustedConfig}={}){
 let stage="historical";
 try{
  const historical=replayHistoricalBundleOffline({directory:historicalDirectory,archiveHash:historicalArchiveHash,trustedConfig});
  need(historical.offlineComponentsVerified===true,"history component");
  const f=readHistoricalReplayBundle({directory:historicalDirectory,archiveHash:historicalArchiveHash}),c=JSON.parse(f["context.json"].toString("utf8")),targets=[...new Set([c.locators.buyer.masterchainBlock,c.locators.admissionTransaction.masterchainBlock])].sort();
  stage="mixed_routes";need(Array.isArray(routes)&&JSON.stringify(routes.map(r=>r.target).sort())===JSON.stringify(targets),"exact anchors");
  const reviewed=routes.map(r=>reviewMixedCheckpointComponents({target:r.target,responses:readNativeRouteArchive({directory:routeDirectory,archiveHash:r.archiveHash,historicalArchiveHash,target:r.target,mixed:true}),deriveSessions:true}));
  need(reviewed.every(r=>r.classification==="mixed_checkpoint_components_review_only"),"mixed proof");
  return Object.freeze({classification:"mixed_historical_components_review_only",historicalArchiveHash,reviewedAnchors:targets.length,offlineComponentsVerified:true,...r2ProofFlags});
 }catch{return blocked(stage)}
}
