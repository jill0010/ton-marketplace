// S09: keep production Supabase Data API order discovery compatible with
// PostgREST column projection syntax and exact bigint identities.
import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
const text=readFileSync(new URL("../supabase/functions/admin-index-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
test("S09 order index reads actual table columns rather than SQL expressions",()=>{
 assert.match(text,/\.select\("chain_product_id,payment_state,payment_tx_hash"\)/);
 assert.match(text,/\.select\("id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,/);
 assert.doesNotMatch(text,/\.select\("[^"]*::text/);
});
test("S09 index fails closed on unsafe numeric identifiers",()=>{
 assert.match(text,/Number\.isSafeInteger\(value\)/);
 assert.match(text,/Unsafe Mainnet numeric identity from Data API/);
 assert.match(text,/exactNumeric\(actual\) === exactNumeric\(val\)/);
 assert.match(text,/actual === val/);
 assert.match(text,/Mainnet order immutable identity conflict/);
});

test("S09 order reconciliation and customer status never round unsafe numeric IDs",()=>{
 const files=["../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts","../supabase/functions/marketplace-v3-mainnet-order-status/handler.ts"];
 for(const file of files){
  const code=readFileSync(new URL(file,import.meta.url),"utf8");
  assert.match(code,/Number\.isSafeInteger\(value\)/);
  assert.match(code,/Unsafe Mainnet numeric identity from Data API/);
  assert.match(code,/exactNumeric\(.*chain_order_id\)/);
 }
});

test("S09 Mainnet index discovers older purchases via stable logical-time pagination",()=>{
 assert.match(text,/pageIndex < 3/);
 assert.match(text,/query\.set\("end_lt", \(lastLt - 1n\)\.toString\(\)\)/);
 assert.match(text,/Mainnet transaction pagination is not descending/);
 assert.match(text,/pageLimited: pageLimited \|\| pending\.length > 5/);
});
test("S09 reconciliation rereads indexed payments by their immutable hash",()=>{
 const code=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(code,/\["observed","finalized"\]\.includes\(String\(order\.payment_state\)\)/);
 assert.match(code,/txUrl\.searchParams\.set\("hash", String\(order\.payment_tx_hash\)\)/);
 assert.match(code,/order\.payment_tx_hash !== evidence\.paymentTxHash/);
});

test("S09 Mainnet purchase index exposes stable next-page boundary for sustained discovery",()=>{
 assert.match(text,/const inputCursor = input.end_lt/);
 assert.match(text,/nextEndLt/);
 assert.match(text,/lastLt !== null && lastLt > 1n/);
});

test("S09 cursor does not skip more than five pending customer orders",()=>{
 assert.match(text,/nextEndLt: pending\.length > 5 \? \(inputCursor \?\? null\) : nextEndLt/);
});

test("S09 Mainnet reconciliation mirrors buyer NFT custody without declaring finality",()=>{
 const code=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(code,/method: "get_nft_data", stack: \[\]/);
 assert.match(code,/nftOwner\.toRawString\(\)\.toLowerCase\(\) === order\.buyer_wallet_raw/);
 assert.match(code,/nft_delivery_state: "observed"/);
 assert.match(code,/\.eq\("payment_tx_hash", evidence\.paymentTxHash\)/);
 assert.match(code,/\.eq\("nft_delivery_state", "unverified"\)/);
 assert.doesNotMatch(code,/nft_delivery_state: "finalized"/);
 assert.doesNotMatch(code,/\.update\(\{[^}]*status: "sold"/);
});

test("S09 Mainnet NFT delivery observation continues after independently finalized payment",()=>{
 const code=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(code,/\.in\("payment_state", \["unverified","observed","finalized"\]\)/);
 assert.match(code,/\.eq\("nft_delivery_state", "unverified"\)/);
 assert.match(code,/\.in\("payment_state", \["observed","finalized"\]\)/);
 assert.match(code,/\["observed","finalized"\]\.includes\(String\(order\.payment_state\)\)/);
 assert.match(code,/\.eq\("payment_tx_hash", evidence\.paymentTxHash\)/);
 assert.doesNotMatch(code,/nft_delivery_state: "finalized"/);
});

test("S09 scan advances pending customer observations without starving recent purchases",()=>{
 const code=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(code,/\.eq\("nft_delivery_state", "unverified"\)/);
 assert.match(code,/\.order\("last_observed_at", \{ ascending: true, nullsFirst: true \}\)/);
 assert.match(code,/\.order\("id", \{ ascending: true \}\)\.limit\(5\)/);
 assert.match(code,/\.eq\("marketplace_raw", marketplace\)/);
});


test("S09 index distinguishes RPC pagination from pending order backlog",()=>{
 assert.match(text,/pendingBacklog: pending\.length > 5/);
 assert.match(text,/pageLimited: pageLimited \|\| pending\.length > 5/);
 assert.match(text,/pendingBacklog: false/);
});


test("S09 indexed successful purchases close inventory without claiming settlement finality",()=>{
 assert.match(text,/status: string/);
 assert.match(text,/\.select\("id,price,currency,status,product_metadata,/);
 assert.match(text,/let sold = 0/);
 assert.match(text,/\.eq\("buyer_wallet_raw", observed\.buyerRaw\)|bound\.buyer_wallet_raw !== observed\.buyerRaw/);
 assert.match(text,/\.eq\("tx_hash", observed\.marketplaceTransactionHash\)/);
 assert.match(text,/\.eq\("message_hash", observed\.inboundMessageHash\)/);
 assert.match(text,/\.eq\("tx_success", true\)/);
 assert.match(text,/\.update\(\{ status: "sold", updated_at:/);
 assert.match(text,/\.eq\("id", listing\.id\)\.eq\("status", "listed"\)/);
 assert.match(text,/\.contains\("product_metadata", v4\?\{/);
 assert.doesNotMatch(text,/payment_state: "finalized"/);
});


test("S09 Mainnet buyer order index selects matching chain product IDs rather than a fixed storefront prefix",()=>{
 assert.match(text,/const purchasedIds = \[\.\.\.new Set\(purchases\.map\(buy => buy\.productId\)\)\]/);
 assert.match(text,/\.in\("product_metadata->>v3_mainnet_product_id", purchasedIds\)/);
 assert.match(text,/\.eq\("delivery_mode", "escrow"\)\.in\("status", \["listed", "sold"\]\)/);
 assert.doesNotMatch(text,/Product catalog unavailable or exceeds indexer bound/);
 assert.match(text,/Matching Mainnet product catalog unavailable or ambiguous/);
});


test("S09 purchase index deduplicates identical RPC overlap without confusing separate buyers",()=>{
 assert.match(text,/const seen = new Map<string, Observation>\(\)/);
 assert.match(text,/previous\.marketplaceTransactionHash !== observed\.marketplaceTransactionHash/);
 assert.match(text,/previous\.inboundMessageHash !== observed\.inboundMessageHash/);
 assert.match(text,/previous\.paymentQueryId !== observed\.paymentQueryId/);
 assert.match(text,/previous\.buyerRaw !== observed\.buyerRaw/);
 assert.match(text,/Conflicting Mainnet purchases for one product/);
 assert.match(text,/seen\.set\(id, observed\)/);
});

test("V4 observer uses a distinct version, credential, cursor and catalog namespace",()=>{
 const worker=readFileSync(new URL("../contracts/marketplace/scripts/v3-mainnet-order-reconciliation-worker.mjs",import.meta.url),"utf8");
 const reconcile=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 const intent=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts",import.meta.url),"utf8");
 assert.match(text,/V4_MAINNET_RECONCILE_TOKEN/);
 assert.match(text,/catalogQuery\.in\("product_metadata->>v4_mainnet_product_id", purchasedIds\)/);
 assert.match(text,/V4 escrow binding mismatch/);
 assert.match(reconcile,/if\(!binding\)return response\(origin,503/);
 // The merged V4 admin_reobserve already exists, and is an authenticated
 // root-only separate branch, not part of the operator scan/progress path.
 assert.match(reconcile,/\["scan","settlement_candidates","settlement_progress","admin_reobserve"\]\.includes\(String\(input\.mode\)\)/);
 assert.ok(reconcile.includes('const v4Single=v4&&input.mode==="admin_reobserve"&&Object.keys(input).length===5'));
 assert.ok(reconcile.includes('if (scan || discover || progress)'));
 assert.ok(reconcile.includes('if(!await legacyRootAccess(url,token,true))'));
 assert.ok(reconcile.includes('if(claimError||claims?.claims.sub!==who.user.id||claims?.claims.aal!=="aal2")'));
 assert.ok(reconcile.includes('admin.from("v4_admin_order_reviews").insert('));
 assert.match(reconcile,/V4_MAINNET_RECONCILE_TOKEN/);
 assert.match(reconcile,/\.eq\("marketplace_raw",marketplace\)/);
 assert.match(worker,/V4_MAINNET_RECONCILE_CURSOR_FILE/);
 assert.match(worker,/mainnetObserverFinalityEnabled\(chainVersion,process\.env\)/);
 assert.match(worker,/V4_MAINNET_PAYMENT_FINALITY_TOKEN_FILE/);
 assert.match(intent,/action:"v4-checkout-quote"/);
 assert.match(intent,/marketplace_raw:marketplace\.toRawString\(\)\.toLowerCase\(\)/);
 assert.match(intent,/chain_version:"v4-mainnet",checkout_enabled:false/);
});
