// P3.7 static release boundary. Does not inspect production secrets or live flags.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("candidate mutation RPCs are absent from public runtime entrypoints",()=>{
 const blocked=/v4_offchain_(?:create_order_candidate|advance_order_candidate|review_candidate_delivery|recover_order_candidate|reconcile_order_candidate|prepare_candidate_notice|record_candidate_notice_simulation|append_chain_review)\b/;
 for(const p of ["supabase/functions/v4-telegram-login/index.ts","supabase/functions/v4-customer-mini-app/handler.mjs","src/components/OffchainPurchaseIntent.tsx","src/mini-app/main.tsx"])assert.doesNotMatch(read(p),blocked,p);
});
test("release checklist has no authorizing or override path",()=>{
 const report=JSON.parse(read("docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json"));
 assert.equal(report.decision,"NO_GO");assert.equal(report.realPaymentEnabled,false);assert.equal(report.realTradeEnabled,false);assert.equal(report.productionVerified,false);
 assert.equal(Object.keys(report.blockers).length,8);assert.ok(Object.values(report.blockers).every(x=>x==="not_verified"));
});
