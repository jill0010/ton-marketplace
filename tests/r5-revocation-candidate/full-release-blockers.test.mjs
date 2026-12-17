import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const expected=["native_positive_chain_proof","independent_live_signer_custody","independent_telegram_observer_services","physical_wallet_device_acceptance","immutable_external_archive_and_restore","production_permissions_and_runtime_flags","p2_4_contract_release_prerequisites","independent_final_security_review"];
test("R5 keeps the exact eight original blockers and denies production",()=>{
 const p=JSON.parse(readFileSync(new URL("../../docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json",import.meta.url),"utf8"));
 assert.deepEqual(Object.keys(p.blockers).sort(),expected.sort());
 for(const key of expected)assert.equal(p.blockers[key],"not_verified",key);
 assert.equal(p.decision,"NO_GO");assert.equal(p.realPaymentEnabled,false);assert.equal(p.realTradeEnabled,false);assert.equal(p.productionVerified,false);
});
