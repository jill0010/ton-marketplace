// P3.5/P3.6 source release guard. Not an audit of deployed flags.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("no candidate path authorizes funds, orders, delivery, signing or refunds",()=>{
 for(const name of ["channel-admission-chain-proof.mjs","channel-admission-finality.mjs","channel-admission-chain-journal.mjs","channel-admission-evidence-archive.mjs","channel-admission-order-candidate.mjs","channel-admission-delivery-evidence.mjs","channel-admission-candidate-recovery.mjs","channel-admission-archive-replay.mjs","channel-admission-funds-recovery.mjs","channel-admission-funds-evidence.mjs","channel-admission-funds-journal.mjs","channel-admission-fee-budget.mjs","channel-admission-winner-review.mjs","channel-admission-r1-final-review.mjs","channel-admission-r2-historical-bundle.mjs","channel-admission-r2-native-links.mjs","channel-admission-r2-native-archive.mjs","channel-admission-r2-key-block.mjs","channel-admission-r2-state-simplex.mjs","channel-admission-r2-existing-native-fixture.mjs","channel-admission-r2-final-review.mjs","channel-admission-r3-signer-boundary.mjs","channel-admission-r3-signer-worker.mjs","channel-admission-r3-authenticated-channel.mjs","channel-admission-r3-authenticated-worker.mjs","channel-admission-r3-global-ledger.mjs","channel-admission-r3-ledger-worker.mjs","channel-admission-r3-key-lifecycle.mjs"]){
  const s=readFileSync(new URL("./"+name,import.meta.url),"utf8");
  assert.doesNotMatch(s,/(mayMarkPaid|paymentConfirmed|mayBroadcast|mayNotifyDelivery|refundAuthorized|maySign|realOrderCreated|maySend|mayMigrate|maySettle|mayReopen|liveFeeBoundsVerified|checkpointToMasterchainVerified|offlineReplayVerified|validatorSetDerivedFromChain|simplexConsensusVerified|fullCatchainTransitionVerified|simplexSessionDerivedFromChain|completeNativeConsensusVerified|realPaymentEnabled|realTradeEnabled|productionVerified|independentLiveKeyCustodyVerified|independentLiveEvidenceVerified|independentLiveSignerEvidenceVerified|productionTransportVerified|distributedLedgerVerified|productionKeyLifecycleVerified|externalHeadAnchorVerified)\s*:\s*true/);
  assert.doesNotMatch(s,/\.(sendTransaction|sendBoc|signData)\s*\(/);
  assert.doesNotMatch(s,/v4_offchain_(create_order(?!_candidate)|mark_paid|confirm_payment|deliver)/);
 }
});
