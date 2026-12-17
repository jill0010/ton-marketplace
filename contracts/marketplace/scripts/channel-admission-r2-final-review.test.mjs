import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync,unlinkSync,linkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {reviewR2FinalEvidence} from "./channel-admission-r2-final-review.mjs";
import {ORDER1_ARCHIVES,readVendoredOrder1Artifact} from "./s08-f03-order1-fetch-evidence.mjs";
import {archiveHistoricalReplayBundle} from "./channel-admission-r2-historical-bundle.mjs";
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["checkpointToMasterchainVerified","offlineReplayVerified","nativeReplayVerified","historicalPaymentAuthenticated","validatorSetDerivedFromChain","simplexConsensusVerified","simplexSessionDerivedFromChain","fullCatchainTransitionVerified","completeNativeConsensusVerified","realPaymentEnabled","realTradeEnabled","productionVerified","mayBroadcast","maySign","mayMarkPaid","paymentConfirmed","refundAuthorized","maySettle","mayReopen","mayMigrate","realOrderCreated"])assert.equal(r[k],false,k)};
test("R2 final real historical refund fixture offline replay, exact copied bytes and domain separation",()=>{
 const d=mkdtempSync(join(tmpdir(),"r2-final-refund-"));
 try{
  for(const pin of ORDER1_ARCHIVES)writeFileSync(join(d,pin.file),readVendoredOrder1Artifact(pin),{flag:"wx",mode:0o600});
  const original=reviewR2FinalEvidence({kind:"existing_refund_regression"}),copy=reviewR2FinalEvidence({kind:"existing_refund_regression",refundRoot:d});
  assert.equal(original.classification,"r2_existing_refund_regression_only");assert.equal(copy.reviewHash,original.reviewHash);assert.equal(copy.channelAdmissionPaymentMatched,false);deny(copy);
  assert.equal(reviewR2FinalEvidence({kind:"existing_refund_regression",refundRoot:d,historicalArchiveHash:original.record.archiveDigest}).stage,"input");
  const substituted=reviewR2FinalEvidence({kind:"channel_admission_history",historicalDirectory:d,historicalArchiveHash:original.record.archiveDigest,offlineComponentsVerified:true});assert.equal(substituted.stage,"historical");deny(substituted);
  const pin=ORDER1_ARCHIVES[0],path=join(d,pin.file),old=readFileSync(path);writeFileSync(path,Buffer.concat([old,Buffer.from([0])]));
  assert.equal(reviewR2FinalEvidence({kind:"existing_refund_regression",refundRoot:d}).stage,"existing_refund");
  writeFileSync(path,old);unlinkSync(path);assert.equal(reviewR2FinalEvidence({kind:"existing_refund_regression",refundRoot:d}).classification,"quarantined_r2_final");
  console.log("R2 final existing TESTNET refund components match exact copied bytes; admission and consensus remain blocked");
 }finally{rmSync(d,{recursive:true,force:true})}
});
test("content-addressed but fabricated admission bundle cannot become historical proof",()=>{
 const d=mkdtempSync(join(tmpdir(),"r2-final-fabricated-"));
 try{
  const files={"context.json":Buffer.from(JSON.stringify({schemaVersion:2,networkGlobalId:-3,offlineComponentsVerified:true,checkpointToMasterchainVerified:true})),...Object.fromEntries(["code","buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account"].map(n=>[n+".boc",Buffer.from([1])]))};
  const a=archiveHistoricalReplayBundle({directory:d,files});
  const r=reviewR2FinalEvidence({kind:"channel_admission_history",historicalDirectory:d,historicalArchiveHash:a.archiveHash,routeDirectory:d,routes:[],trustedConfig:{}});
  assert.equal(r.classification,"quarantined_r2_final");assert.equal(r.stage,"historical");deny(r);
 }finally{rmSync(d,{recursive:true,force:true})}
});
