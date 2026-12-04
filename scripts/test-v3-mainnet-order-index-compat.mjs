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
});

test("S09 order reconciliation and customer status never round unsafe numeric IDs",()=>{
 const files=["../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts","../supabase/functions/marketplace-v3-mainnet-order-status/index.ts"];
 for(const file of files){
  const code=readFileSync(new URL(file,import.meta.url),"utf8");
  assert.match(code,/Number\.isSafeInteger\(value\)/);
  assert.match(code,/Unsafe Mainnet numeric identity from Data API/);
  assert.match(code,/exactNumeric\(.*chain_order_id\)/);
 }
});
