import test from "node:test";
import assert from "node:assert/strict";
import {CURRENT_ORDER,V4_ORDER,V4_ORDER_PINS,UNIFIED_V4_ORDER,UNIFIED_V4_ORDER_PINS,readCurrentOrderEnrollment} from "./s08-f03-current-order-build-bundles.mjs";
const OLD_VAULT="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
test("current S08 order points to the new TESTNET Vault and authentic refund hashes",()=>{
 assert.equal(CURRENT_ORDER.networkGlobalId,-3);
 assert.equal(CURRENT_ORDER.orderId,"1");
 assert.equal(CURRENT_ORDER.epoch,1);
 assert.equal(CURRENT_ORDER.dispatchTransactionHash,
 "b8438374a84d1255ded6d288bae75b48800b32244bbe5af7ee15407e33ce69de");
 assert.equal(CURRENT_ORDER.receiptTransactionHash,
 "ed9fdadca0c38aad16788b60b81121c44774e9210aaef7db29263584e6055f9b");
 assert.notEqual(CURRENT_ORDER.vault,OLD_VAULT);
});
test("current bundle builder refuses the archived Vault before accessing any evidence",()=>{
 assert.throws(()=>readCurrentOrderEnrollment({networkGlobalId:-3,roles:[0,1,2,0].map(i=>({
  policy:{networkGlobalId:-3,marketplace:CURRENT_ORDER.marketplace,
    vault:OLD_VAULT,signerIndex:i,owner:CURRENT_ORDER.buyer,
    verifier:CURRENT_ORDER.marketplace,fundingSource:CURRENT_ORDER.buyer},
  expectedCodeHash:"a".repeat(64)
 }))}),/pins mismatch/);
 assert.throws(()=>readCurrentOrderEnrollment({networkGlobalId:-239,roles:[]}),/Four enrolled TESTNET/);
});

test("V4 staging pins the real existing order separately from the old V3 instance",()=>{
 assert.equal(V4_ORDER.networkGlobalId,-3);
 assert.equal(V4_ORDER.minMasterchainSeqno,102772769);
 assert.notEqual(V4_ORDER.marketplace,CURRENT_ORDER.marketplace);
 assert.notEqual(V4_ORDER.vault,CURRENT_ORDER.vault);
 assert.equal(V4_ORDER_PINS.publicKeys.length,3);
 assert.equal(new Set(V4_ORDER_PINS.publicKeys).size,3);
 assert.throws(()=>readCurrentOrderEnrollment({networkGlobalId:-3,roles:[0,1,2,0].map(i=>({
 policy:{networkGlobalId:-3,marketplace:CURRENT_ORDER.marketplace,vault:CURRENT_ORDER.vault,signerIndex:i,owner:V4_ORDER_PINS.owner,verifier:V4_ORDER_PINS.verifier,fundingSource:V4_ORDER_PINS.fundingSource},expectedCodeHash:"a".repeat(64)
 }))},{version:"v4"}),/pins mismatch/);
});

test("unified V4 refund evidence is isolated from both previous order instances",()=>{
 assert.equal(UNIFIED_V4_ORDER.networkGlobalId,-3);
 assert.equal(UNIFIED_V4_ORDER.minMasterchainSeqno,102935733);
 assert.equal(UNIFIED_V4_ORDER.dispatchTransactionHash,"5227f2e7715331d9c349160db31117ee28f8a9940eccb65b82f6af8a4e17fe7b");
 assert.equal(UNIFIED_V4_ORDER.receiptTransactionHash,"495f34bb890bcd98edb3a9d02c0f6c5fd1af295c87a6278bba25252d4e84d567");
 assert.equal(UNIFIED_V4_ORDER_PINS.owner,"0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d");
 assert.notEqual(UNIFIED_V4_ORDER.vault,V4_ORDER.vault);
 assert.notEqual(UNIFIED_V4_ORDER.marketplace,V4_ORDER.marketplace);
 const roles=[0,1,2,0].map(i=>({policy:{networkGlobalId:-3,marketplace:V4_ORDER.marketplace,vault:V4_ORDER.vault,signerIndex:i,owner:V4_ORDER_PINS.owner,verifier:V4_ORDER_PINS.verifier,fundingSource:V4_ORDER_PINS.fundingSource},expectedCodeHash:"a".repeat(64)}));
 assert.throws(()=>readCurrentOrderEnrollment({networkGlobalId:-3,roles},{version:"unified-v4"}),/pins mismatch/);
 assert.throws(()=>readCurrentOrderEnrollment({networkGlobalId:-239,roles},{version:"unified-v4"}),/Four enrolled TESTNET/);
});
