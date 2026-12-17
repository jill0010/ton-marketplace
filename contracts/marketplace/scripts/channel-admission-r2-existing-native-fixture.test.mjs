import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {replayExistingTestnetRefundFixture} from "./channel-admission-r2-existing-native-fixture.mjs";
test("existing native testnet refund block and exact message replay offline, never a ChannelAdmission payment",()=>{
 const r=replayExistingTestnetRefundFixture();
 assert.equal(r.classification,"existing_testnet_refund_components_review_only",JSON.stringify(r));assert.equal(r.historicalRefundComponentMatched,true);assert.match(r.postStateHash,/^[0-9a-f]{64}$/);
 for(const k of ["channelAdmissionPaymentMatched","rawCheckpointProofPresent","nativeReplayVerified","offlineReplayVerified","checkpointToMasterchainVerified","historicalPaymentAuthenticated","maySign","mayBroadcast","paymentConfirmed"])assert.equal(r[k],false,k);
 console.log("R2 existing TESTNET refund native block/message component replay passed; no full checkpoint proof");
 const d=mkdtempSync(join(tmpdir(),"r2-bad-"));
 try{writeFileSync(join(d,"refund-shard.boc"),Buffer.from([1]));assert.equal(replayExistingTestnetRefundFixture({root:d}).classification,"quarantined")}finally{rmSync(d,{recursive:true,force:true})}
});
