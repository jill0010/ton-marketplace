// Stage an evidence-ready testnet order into the existing single-host workers.
// No secrets, signing, wallet calls or broadcast. Verify all inputs first.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,copyFileSync,constants,lstatSync,chownSync,chmodSync,unlinkSync} from "node:fs";
import {join,dirname} from "node:path";
import {hasOrderLock} from "./v3-testnet-order-identity.mjs";
import {V4_ORDER_PINS,UNIFIED_V4_ORDER_PINS} from "./s08-f03-current-order-build-bundles.mjs";
import {execFileSync} from "node:child_process";
import {prepareTestnetReviewTask,deriveTestnetReviewCandidate} from "./v3-testnet-settlement-task-generator.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {withLiveTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
const input=JSON.parse(readFileSync(process.argv[2],"utf8"));
const {expected}=input;
const rawSnapshot=input.stagingSnapshot;
const snapshot=rawSnapshot?(()=>{
 const fields=["account","masterchainBlock","shardBlock","masterchainBoc","accountProofBoc"];
 if(fields.some(k=>typeof rawSnapshot[k]!=="string"||!rawSnapshot[k])||
    rawSnapshot.networkGlobalId!==-3)
  throw Error("Incomplete raw testnet staging snapshot");
 return {account:rawSnapshot.account,networkGlobalId:-3,
  masterchainBlock:rawSnapshot.masterchainBlock,
  shardBlock:rawSnapshot.shardBlock,
  masterchainBytes:Buffer.from(rawSnapshot.masterchainBoc,"base64"),
  accountProofBytes:Buffer.from(rawSnapshot.accountProofBoc,"base64")};
})():undefined;

// Every signer must hold its own operator-enrolled, locally accessible proof
// bundle. Never fabricate three "independent" proofs from a single object.
const bundles=input.signerBundles;
const settlementBundle=input.settlementBundle;
if(!Array.isArray(bundles)||bundles.length!==3||
   !bundles.every(b=>b?.policy&&b?.vaultProof&&b?.evidence&&b?.localProof)||
   !settlementBundle?.policy||!settlementBundle?.vaultProof||
   !settlementBundle?.evidence||!settlementBundle?.localProof)
 throw Error("Three signer-specific bundles and one settlement proof bundle required");
// Statement expiry and Masterchain height are derived at staging time.
// Disallow an externally authored short-lived body/expiry.
if(input.fields!==undefined)throw Error("Untrusted caller-supplied statement fields prohibited");
// Produce one coherent immutable statement for all four proof reviews.
const fields=deriveTestnetReviewCandidate({expected,signerBundles:bundles});
const task=prepareTestnetReviewTask({fields,expected});
const id=task.orderId;
if(!/^[1-9][0-9]{0,19}$/.test(id))throw Error("Invalid order");
for(let i=0;i<3;i++){
 const b=bundles[i];
 if(b.policy.signerIndex!==i)throw Error("Signer policy index mismatch");
 const report=verifyLocalAutomaticReview({statementBoc:task.statementBoc,
   policy:b.policy,signerIndex:i,evidence:b.evidence,localProof:b.localProof});
 if(report.cryptographicEvidenceVerified!==true||
    report.policyIdentityMatched!==true||report.statementHash!==task.statementHash)
  throw Error("Signer evidence verification failed: "+i);
 const live=await withLiveTestnetVaultProof({statementBoc:task.statementBoc,...b.vaultProof,snapshot});
 if(live.latestVaultStateVerified!==true||live.statementHash!==task.statementHash||
    live.unchangedThroughAuthenticatedHead!==true)
  throw Error("Signer Vault verification failed: "+i);
}
if(settlementBundle.policy.signerIndex!==0)throw Error("Settlement policy must pin signer 0");
const reviewed=verifyLocalAutomaticReview({statementBoc:task.statementBoc,
 policy:settlementBundle.policy,signerIndex:0,
 evidence:settlementBundle.evidence,localProof:settlementBundle.localProof});
if(reviewed.cryptographicEvidenceVerified!==true||reviewed.statementHash!==task.statementHash)
 throw Error("Settlement proof bundle verification failed");
const live=await withLiveTestnetVaultProof({statementBoc:task.statementBoc,...settlementBundle.vaultProof,snapshot});
if(live.latestVaultStateVerified!==true||live.statementHash!==task.statementHash||live.unchangedThroughAuthenticatedHead!==true)
 throw Error("Current Vault verification failed");
// All historical and current proof gates above must pass before the first write.
const base="/etc/ton-v3-testnet-settlement",state="/var/lib/ton-v3-testnet-settlement";
const inbox=state+"/inbox",role="ton-v3-testnet-settlement";
const workerPath=base+"/worker.json",policyPath=base+"/producer.json";
const worker=JSON.parse(readFileSync(workerPath,"utf8"));
const policy=existsSync(policyPath)?JSON.parse(readFileSync(policyPath,"utf8")):
 {networkGlobalId:-3,mode:"review-task-producer",orders:{}};
if(policy.networkGlobalId!==-3||policy.mode!=="review-task-producer"||
   worker.networkGlobalId!==-3)throw Error("Invalid TESTNET operator configuration");
if(expected.networkGlobalId!==-3||expected.schemaVersion!==2||
   expected.orderId!==id)
 throw Error("Pinned TESTNET order required");
if(hasOrderLock(state,expected))throw Error("Current Vault has an unresolved prior submission");
const previous=policy.orders?.[id];
const migration=worker.marketplace!==expected.marketplace||
 (previous&&previous.vault!==expected.vault);
const targetMarketplace="0:29483b2bd26e796936c64d1583acdc91a36f308095c8474ceb7f0b4cdfb6693e";
const targetVault="0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be";
const v4Migration=process.argv[3]==="--migrate-v4-testnet"||process.argv[3]==="--migrate-unified-v4-testnet";
const migrationPins=process.argv[3]==="--migrate-unified-v4-testnet"?UNIFIED_V4_ORDER_PINS:V4_ORDER_PINS;
if(v4Migration&&Object.keys(migrationPins.order).some(k=>expected[k]!==migrationPins.order[k]))
 throw Error("V4 migration must pin the exact existing TESTNET order");
if(migration){
 if(!(v4Migration||(process.argv[3]==="--migrate-current-testnet"&&
    expected.marketplace===targetMarketplace&&expected.vault===targetVault))||
    worker.owner!==settlementBundle.vaultProof.policy.owner||
    worker.authorizedSender!==worker.owner)
   throw Error("Explicit correct-instance TESTNET migration authorization required");
}
// Do not allow an unverified rerun to lower a previously pinned deployment.
if(!migration&&worker.marketplace!==expected.marketplace)
 throw Error("Settlement worker marketplace differs from staged order");
const writes=[
 // Always disable broadcasting before replacing signer bundles, even when
 // this is a same-instance evidence refresh rather than a migration.
 {path:workerPath,value:{...worker,marketplace:expected.marketplace,
      epoch:expected.epoch,mode:"assemble-only"},role},
 ...bundles.map((value,i)=>({path:"/etc/ton-v3-testnet-signer-"+i+"/orders/"+id+".json",
     value,role:"ton-v3-testnet-signer-"+i})),
 {path:base+"/orders/"+id+".json",value:settlementBundle,role},
 {path:policyPath,value:{...policy,orders:{...policy.orders,[id]:expected}},role},
 {path:inbox+"/"+id+".json",value:{kind:"testnet-settlement-candidate/v1",fields},role}
];
const roles=[role,...[0,1,2].map(i=>"ton-v3-testnet-signer-"+i)];
// Stage every replacement in a private temporary file before modifying any
// effective policy; backup all old files including mode and ownership.
function safeExisting(path){
 if(!existsSync(path))return null;
 const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o022)!==0)
  throw Error("Unsafe operator configuration target: "+path);
 return st;
}
const backupDir=base+"/migration-backup-"+Date.now()+"-"+process.pid;
mkdirSync(backupDir,{mode:0o700});
const prepared=[];
let changed=0;
try{
 for(let i=0;i<writes.length;i++){
  const w=writes[i],prior=safeExisting(w.path);
  if(!lstatSync(dirname(w.path)).isDirectory())throw Error("Missing operator directory");
  const gid=Number(execFileSync("id",["-g",w.role],{encoding:"utf8"}).trim());
  if(!Number.isSafeInteger(gid)||gid<=0)throw Error("Invalid service group");
  const backup=join(backupDir,"previous-"+i+".json");
  if(prior)copyFileSync(w.path,backup,constants.COPYFILE_EXCL);
  const temp=w.path+".stage-"+process.pid;
  writeFileSync(temp,JSON.stringify(w.value)+"\n",{flag:"wx",mode:0o600});
  chownSync(temp,0,gid);chmodSync(temp,0o640);
  prepared.push({...w,prior,backup,temp});
 }
 // All proof reviews completed before this point; stop only the affected
 // workers, including signers, not the relay. No wallet call occurs here.
 for(const r of roles){
  const getState=()=>execFileSync("systemctl",
   ["show",r,"--property=ActiveState","--value"],{encoding:"utf8"}).trim();
  const status=getState();
  if(status!=="inactive"&&status!=="active")
   throw Error("Unexpected service state: "+r);
  if(status==="active")execFileSync("systemctl",["stop",r],{timeout:30000});
  if(getState()!=="inactive")throw Error("Worker did not stop: "+r);
 }
 for(const w of prepared){renameSync(w.temp,w.path);changed++;}
}catch(error){
 // Fail closed: workers were stopped before writes. Restore all earlier
 // configuration bytes and ownership; never clear settlement submission locks.
 for(let i=changed-1;i>=0;i--){
  const w=prepared[i];
  try{
   if(w.prior){
    const rollback=w.path+".rollback-"+process.pid;
    copyFileSync(w.backup,rollback,constants.COPYFILE_EXCL);
    chownSync(rollback,w.prior.uid,w.prior.gid);
    chmodSync(rollback,w.prior.mode&0o777);
    renameSync(rollback,w.path);
   }else unlinkSync(w.path);
  }catch(restoreError){console.error("Manual recovery required for",w.path,restoreError.message);}
 }
 throw error;
}finally{
 for(const w of prepared){try{unlinkSync(w.temp);}catch{}}
}
// For an instance migration, operator must deliberately restart signing
// after checking current pinned policy. Broadcasting remains assemble-only.
console.log(JSON.stringify({orderId:id,statementHash:task.statementHash,
 staged:true,migrated:Boolean(migration),backup:backupDir,
 networkGlobalId:-3,signerServicesRestarted:false,broadcastEnabled:false}));
