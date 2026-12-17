// R2 A: private historical replay bundle, read-only acquisition and offline
// component verification. No offline checkpoint-to-MC proof yet.
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {lstatSync,fstatSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,mkdtempSync,renameSync,rmSync,readdirSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {tmpdir} from "node:os";
import {assembleBoundFixtureQuorum} from "./channel-admission-independent-review.mjs";
import {acquireAdmissionPaymentEvidence} from "./channel-admission-evidence-acquire.mjs";
import {acquireHistoricalAdmissionAccounts} from "./channel-admission-historical-account.mjs";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {verifyHistoricalAdmissionPayment,inspectAdmissionAcceptedTransition,inspectAdmissionPaymentCells} from "./channel-admission-chain-proof.mjs";
import {fetchHistoricalTestnetBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
const need=(x,m)=>{if(!x)throw Error(m)},hash=x=>createHash("sha256").update(x).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const raw=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&!/^0:0+$/.test(x);
const flags=Object.freeze({networkGlobalId:-3,fixtureOnly:true,paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,maySign:false,refundAuthorized:false,independentLiveSignerEvidenceVerified:false,offlineReplayVerified:false,currentFreshnessVerified:false,externalImmutableBackupVerified:false});
const blocked=stage=>Object.freeze({classification:"quarantined",stage,nativeReplayVerified:false,offlineComponentsVerified:false,...flags});
const PIN={seqno:58834988,rootHash:Buffer.from("jHEWFMBqUT4CbdFFby8Bo7W0EvWpn/GwUOI+mxAyMdk=","base64").toString("hex"),fileHash:Buffer.from("iYwlpFmaM76gtELoDsOHdGHqrIJLSX67vGcPfQd5Jdc=","base64").toString("hex"),binarySha256:"adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb"};
const limits=Object.freeze({"context.json":2*1024*1024,"code.boc":8*1024*1024,"buyer-shard.boc":32*1024*1024,"admission-shard.boc":32*1024*1024,"buyer-masterchain.boc":32*1024*1024,"admission-masterchain.boc":32*1024*1024,"old-account.boc":8*1024*1024,"new-account.boc":8*1024*1024});
const names=Object.keys(limits).sort();
// Strict JSON only. No config secrets, byte buffers, tokens or arbitrary
// executable objects in context. The original fixture observations contain
// private identities; directory ownership alone is not production encryption.
function json(value,depth=0){
 need(depth<=32,"context nesting");
 if(value===null||typeof value==="boolean"||typeof value==="string"||Number.isSafeInteger(value))return value;
 if(Array.isArray(value)){need(value.length<=4000,"context array");return value.map(x=>json(x,depth+1))}
 need(value&&[Object.prototype,null].includes(Object.getPrototypeOf(value)),"context type");
 const pairs=Object.entries(value);need(pairs.length<=200,"context keys");
 for(const [k] of pairs)need(!/private.?key|secret|namespace.?key|recipient.?key|token|password|api.?key|authorization/i.test(k)&&!["__proto__","constructor","prototype"].includes(k),"secret or unsafe context key");
 return Object.fromEntries(pairs.map(([k,v])=>[k,json(v,depth+1)]));
}
function canonical(x){return JSON.stringify(json(x))}
function codeCell(bytes){need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=limits["code.boc"],"code bytes");const a=Cell.fromBoc(bytes);need(a.length===1&&!a[0].isExotic,"code cell");return a[0]}
function publicConfig(config){
 need(config?.fixtureOnly===true&&config.policy?.networkGlobalId===-3&&config.policy.mayDeploy===false&&config.policy.mayBroadcast===false&&config.code instanceof Cell&&Array.isArray(config.sourceIds)&&config.sourceIds.length===3&&Array.isArray(config.policy.validators)&&config.policy.validators.length===3,"fixture configuration");
 return json({fixtureOnly:true,sourceIds:config.sourceIds,botId:config.botId,policy:{networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash:config.policy.codeHash,validators:config.policy.validators}});
}
function candidate({config,job,request,submissions,reviewTime}){
 const a=assembleBoundFixtureQuorum({config,job,request,submissions,now:reviewTime}),s=job.snapshot,e=submissions[0].evidence;
 return {networkGlobalId:-3,mayBroadcast:false,reviewId:request.reviewId,admission:s.admission_address,buyer:s.buyer_wallet,assetCommitment:s.asset_commitment,codeHash:s.code_hash,termsHash:request.termsHash,quoteHash:request.quoteHash,bodyHash:a.body.hash().toString("hex"),amountNano:a.report.amountNano,epoch:e.chain.epoch,validators:config.policy.validators,createdAt:Math.floor(Date.parse(e.review.createdAt)/1000),payUntil:request.payUntil};
}
function loc(l,account){
 need(l?.account===account&&raw(account)&&hex(l.hash)&&typeof l.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(l.lt)&&BigInt(l.lt)<(1n<<64n),"transaction locator");
 const mc=parseLiteBlockId(l.masterchainBlock,-1),shard=parseLiteBlockId(l.shardBlock,0);
 need(Number(mc.split(",")[2].split(")")[0])>=PIN.seqno,"checkpoint range");
 return {account,lt:l.lt,hash:l.hash,masterchainBlock:mc,shardBlock:shard};
}
export function prepareHistoricalReplayContext({config,job,request,submissions,reviewTime,locators,expected}={}){
 const c=candidate({config,job,request,submissions,reviewTime});
 need(expected?.networkGlobalId===-3&&expected.reviewId===c.reviewId&&expected.admission===c.admission&&expected.bodyHash===c.bodyHash&&expected.quoteHash===c.quoteHash&&expected.amountNano===c.amountNano&&hex(expected.evidenceHash)&&hex(expected.buyerTransactionHash)&&hex(expected.admissionTransactionHash)&&hex(expected.messageHash)&&hex(expected.postStateHash)&&expected.paymentConfirmed===false&&expected.mayBroadcast===false,"expected evidence identity");
 const buyer=loc(locators?.buyer,c.buyer),admissionTransaction=loc(locators?.admissionTransaction,c.admission);
 need(buyer.hash===expected.buyerTransactionHash&&admissionTransaction.hash===expected.admissionTransactionHash&&buyer.hash!==admissionTransaction.hash&&expected.buyerMasterchainBlock===buyer.masterchainBlock&&expected.admissionMasterchainBlock===admissionTransaction.masterchainBlock,"locator identity");
 // Exact historical job, observations and signatures; never archive HMAC keys.
 return json({schemaVersion:2,networkGlobalId:-3,checkpoint:PIN,publicConfig:publicConfig(config),job,request,submissions,reviewTime,locators:{buyer,admissionTransaction},expected:{networkGlobalId:-3,reviewId:c.reviewId,admission:c.admission,bodyHash:c.bodyHash,quoteHash:c.quoteHash,amountNano:c.amountNano,codeHash:c.codeHash,buyerTransactionHash:expected.buyerTransactionHash,admissionTransactionHash:expected.admissionTransactionHash,messageHash:expected.messageHash,postStateHash:expected.postStateHash,fundedAt:expected.fundedAt,buyerMasterchainBlock:buyer.masterchainBlock,admissionMasterchainBlock:admissionTransaction.masterchainBlock,evidenceHash:expected.evidenceHash,paymentConfirmed:false,mayBroadcast:false}});
}
export function replayHistoricalSignedContext({context,codeBoc,trustedConfig}={}){
 need(context?.schemaVersion===2&&context.networkGlobalId===-3&&canonical(context.checkpoint)===canonical(PIN),"context schema or checkpoint");
 const code=codeCell(codeBoc);
 need(canonical(publicConfig(trustedConfig))===canonical(context.publicConfig)&&code.hash().equals(trustedConfig.code.hash()),"external trusted config mismatch");
 const args={config:{...trustedConfig,code},job:context.job,request:context.request,submissions:context.submissions,reviewTime:context.reviewTime};
 const c=candidate(args),reconstructed=prepareHistoricalReplayContext({...args,locators:context.locators,expected:context.expected});
 need(canonical(reconstructed)===canonical(context),"context changed");
 return c;
}
function privateDir(d){need(typeof d==="string"&&isAbsolute(d),"absolute directory");const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private directory")}
function sync(p){const f=openSync(p,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function safeRead(p,max){
 const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(f);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=max,"unsafe file");const b=readFileSync(f);need(b.length===s.size&&fstatSync(f).size===s.size,"file changed");return b}finally{closeSync(f)}
}
function entriesFor(files){need(files&&JSON.stringify(Object.keys(files).sort())===JSON.stringify(names),"complete historical files");return names.map(name=>{const b=files[name];need(Buffer.isBuffer(b)&&b.length>0&&b.length<=limits[name],"bounded file");return {name,bytes:b.length,sha256:hash(b)}})}
export function readHistoricalReplayBundle({directory,archiveHash}={}){
 privateDir(directory);need(hex(archiveHash),"archive hash");const d=join(directory,archiveHash);privateDir(d);
 const manifest=safeRead(join(d,"manifest.json"),16384);need(hash(manifest)===archiveHash,"manifest mismatch");
 need(JSON.stringify(readdirSync(d).sort())===JSON.stringify([...names,"manifest.json"].sort()),"extra or missing files");
 const files=Object.fromEntries(names.map(n=>[n,safeRead(join(d,n),limits[n])]));
 need(manifest.equals(Buffer.from(JSON.stringify({schemaVersion:2,files:entriesFor(files)}))),"file digest mismatch");
 return files;
}
export function archiveHistoricalReplayBundle({directory,files,expectedArchiveHash}={}){
 privateDir(directory);const manifest=Buffer.from(JSON.stringify({schemaVersion:2,files:entriesFor(files)})),archiveHash=hash(manifest);
 // Expected digest checked BEFORE any restore publication.
 need(expectedArchiveHash===undefined||expectedArchiveHash===archiveHash,"restore digest mismatch");
 const tmp=mkdtempSync(join(directory,".stage-"));
 try{
  for(const n of [...names,"manifest.json"]){const path=join(tmp,n);writeFileSync(path,n==="manifest.json"?manifest:files[n],{flag:"wx",mode:0o600});sync(path)}
  sync(tmp);try{renameSync(tmp,join(directory,archiveHash));sync(directory)}catch(e){if(!["EEXIST","ENOTEMPTY"].includes(e?.code))throw e}
  readHistoricalReplayBundle({directory,archiveHash});
  return Object.freeze({archiveHash,integrityMatched:true,...flags});
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
export function restoreHistoricalReplayBundle({sourceDirectory,destinationDirectory,archiveHash}={}){
 privateDir(sourceDirectory);privateDir(destinationDirectory);const a=lstatSync(sourceDirectory),b=lstatSync(destinationDirectory);need(a.dev!==b.dev||a.ino!==b.ino,"distinct directories");
 return archiveHistoricalReplayBundle({directory:destinationDirectory,files:readHistoricalReplayBundle({directory:sourceDirectory,archiveHash}),expectedArchiveHash:archiveHash});
}
export function replayHistoricalBundleOffline({directory,archiveHash,trustedConfig}={}){
 let stage="archive";
 try{
  const f=readHistoricalReplayBundle({directory,archiveHash}),context=JSON.parse(f["context.json"].toString("utf8"));
  stage="signed_context";const c=replayHistoricalSignedContext({context,codeBoc:f["code.boc"],trustedConfig});
  stage="block_membership";
  const tx=(l,prefix)=>{
   need(verifyRefundShardDescriptor(f[prefix+"-masterchain.boc"],l.masterchainBlock,l.shardBlock,l.account).exactDescriptorMatched===true,"descriptor");
   return getExactTransactionCellFromBlock(f[prefix+"-shard.boc"],{...l,networkGlobalId:-3});
  };
  const b=tx(context.locators.buyer,"buyer"),a=tx(context.locators.admissionTransaction,"admission");
  stage="payment_transition";
  const m=inspectAdmissionPaymentCells(c,b.transactionCell,a.transactionCell),s=inspectAdmissionAcceptedTransition(c,a.transaction,f["old-account.boc"],f["new-account.boc"]);
  const e={networkGlobalId:-3,reviewId:c.reviewId,admission:c.admission,bodyHash:c.bodyHash,quoteHash:c.quoteHash,amountNano:c.amountNano,codeHash:c.codeHash,buyerLt:String(b.transaction.lt),admissionLt:String(a.transaction.lt),...m,postStateHash:s.postStateHash,fundedAt:s.fundedAt,buyerMasterchainBlock:context.locators.buyer.masterchainBlock,admissionMasterchainBlock:context.locators.admissionTransaction.masterchainBlock};
  need(hash(JSON.stringify(e))===context.expected.evidenceHash&&Object.entries(context.expected).filter(([k])=>k in e).every(([k,v])=>e[k]===v),"historical digest");
  return Object.freeze({classification:"offline_components_review_only",archiveHash,evidenceHash:context.expected.evidenceHash,offlineComponentsVerified:true,checkpointToMasterchainVerified:false,nativeReplayVerified:false,historicalPaymentAuthenticated:false,...flags});
 }catch{return blocked(stage)}
}
// Exact pre-existing testnet target only. Pinned official native verifier
// runs read-only queries; no user-provided proof flags accepted. The stored
// MC blocks do NOT replace the missing raw checkpoint proof links/signatures.
export async function captureHistoricalBundleOnce({directory,target,config,job,request,submissions,reviewTime,local}={}){
 let d,stage="input";
 try{
  privateDir(directory);const c=candidate({config,job,request,submissions,reviewTime});
  need(target?.networkGlobalId===-3&&target.buyer===c.buyer&&target.admission===c.admission&&hex(target.transactionHash)&&hex(target.messageHash)&&isAbsolute(local?.binary??"")&&isAbsolute(local?.config??""),"exact target");
  stage="discovery";const found=await acquireAdmissionPaymentEvidence({target});d=mkdtempSync(join(tmpdir(),"r2-history-"));
  const stageFile=(name,bytes)=>{const p=join(d,name);writeFileSync(p,bytes,{flag:"wx",mode:0o600});return p};
  const proof={networkGlobalId:-3,admission:c.admission,buyer:{...found.buyer,blockFile:stageFile("buyer.boc",found.buyer.blockBytes)},admissionTransaction:{...found.admissionTransaction,blockFile:stageFile("admission.boc",found.admissionTransaction.blockBytes)}};
  stage="historical_accounts";const a=authenticateChannelTransaction(proof.admissionTransaction,c.admission,local);
  const {old,next}=await acquireHistoricalAdmissionAccounts({account:c.admission,anchor:a.masterchainBlock,transaction:a.transaction});
  proof.oldAccountFile=stageFile("old.boc",old);proof.newAccountFile=stageFile("new.boc",next);
  stage="native_historical_proof";const h=verifyHistoricalAdmissionPayment({config,job,request,submissions,reviewTime,proof,local});
  need(h.admissionTransactionHash===target.transactionHash&&h.messageHash===target.messageHash,"target changed");
  const locators={buyer:{...found.buyer,masterchainBlock:h.buyerMasterchainBlock},admissionTransaction:{...found.admissionTransaction,masterchainBlock:h.admissionMasterchainBlock}};
  const context=prepareHistoricalReplayContext({config,job,request,submissions,reviewTime,locators,expected:h});
  stage="archive";
  const buyerMc=await fetchHistoricalTestnetBlock({blockId:h.buyerMasterchainBlock,workchain:-1}),admissionMc=h.buyerMasterchainBlock===h.admissionMasterchainBlock?buyerMc:await fetchHistoricalTestnetBlock({blockId:h.admissionMasterchainBlock,workchain:-1});
  const files={"context.json":Buffer.from(canonical(context)),"code.boc":config.code.toBoc(),"buyer-shard.boc":found.buyer.blockBytes,"admission-shard.boc":found.admissionTransaction.blockBytes,"buyer-masterchain.boc":buyerMc,"admission-masterchain.boc":admissionMc,"old-account.boc":old,"new-account.boc":next};
  const archive=archiveHistoricalReplayBundle({directory,files});
  stage="offline_components";const replay=replayHistoricalBundleOffline({directory,archiveHash:archive.archiveHash,trustedConfig:config});need(replay.offlineComponentsVerified===true,"offline component mismatch");
  return Object.freeze({classification:"native_historical_capture_review_only",archiveHash:archive.archiveHash,evidenceHash:h.evidenceHash,nativeHistoricalVerificationPerformed:true,offlineComponentsVerified:true,nativeReplayVerified:false,...flags});
 }catch{return blocked(stage)}finally{if(d)rmSync(d,{recursive:true,force:true})}
}
