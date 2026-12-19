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

test("Mini App connection remains separate and cannot submit a payment",()=>{
 const wallet=read("src/mini-app/wallet-view.tsx");
 assert.match(wallet,/function createMiniTransport\(\)\{\s*const memory=new Map<string,string>\(\)\s*const connector=new TonConnect/);
 assert.match(wallet,/useState\(createMiniTransport\)/);
 assert.match(wallet,/<WalletControls \{\.\.\.props\} connector=\{connector\} memory=\{memory\}\/>/);
 assert.match(wallet,/<WalletIdentity key=\{identity\}/);
 assert.match(wallet,/life\.close\(\)/);
 assert.match(wallet,/miniSnapshotCurrent\(life,/);
 assert.match(wallet,/scope\.current===life&&life\.valid\(\)/);
 assert.match(wallet,/ui\.setConnectionNetwork\("-239"\)/);
 assert.match(wallet,/restoreConnection=\{false\}/);
 assert.doesNotMatch(wallet,/\.(sendTransaction|signData|signMessage|restoreConnection)\s*\(/);
 // Permit only clearing the connection parameters or the exact identity-only
 // TON Proof request from the separately validated mini-app challenge.
 const calls=[...wallet.matchAll(/\.setConnectRequestParameters\s*\(([^\n]*?)\)/g)].map(m=>m[1]);
 assert.equal(calls.length,(wallet.match(/\.setConnectRequestParameters\b/g)||[]).length);
 assert.ok(calls.length>0);
 assert.equal(calls.filter(x=>x!=="null").length,1);
 assert.ok(calls.every(x=>x==="null"||x==='{"state":"ready","value":{"tonProof":p.payload}}'||x==='{state:"ready",value:{tonProof:p.payload}}'));
 assert.match(wallet,/\^mini-app-v1:\[0-9a-f\]\{64\}\$/);
 const flow=read("src/mini-app/wallet-proof-flow.ts");
 assert.match(wallet,/setChallenge:p=>\{\s*if\(typeof p\.payload!=="string"\|\|!\/\^mini-app-v1:\[0-9a-f\]\{64\}\$\/\.test\(p\.payload\)\)throw Error/);
 assert.match(flow,/a\.payload=p\.payload[\s\S]*?this\.ports\.setChallenge\(p\)/);
 assert.match(flow,/item\.proof\.payload!==expected/);
 assert.match(flow,/account\.chain!=="-239"/);
 assert.match(flow,/responseLive\(a,p\)/);
 assert.match(flow,/this\.ports\.verify\(a\.ctx,input\)/);
 assert.doesNotMatch(flow,/\.(sendTransaction|signData|signMessage|restoreConnection|setConnectRequestParameters)\s*\(/);
 assert.doesNotMatch(flow,/localStorage|sessionStorage/);
 assert.doesNotMatch(wallet,/localStorage|sessionStorage/);
});
test("final NO_GO report remains non-authorizing even when candidate tests pass",()=>{
 const report=JSON.parse(read("docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json"));
 const final=read("docs/operations/V4_OFFCHAIN_P3_7_FINAL_NO_GO.md");
 assert.equal(report.decision,"NO_GO");
 assert.match(final,/Decision: NO_GO/);
 assert.match(final,/Production verified: false/);
 for(const key of Object.keys(report.blockers))assert.ok(final.includes(key),key);
});
