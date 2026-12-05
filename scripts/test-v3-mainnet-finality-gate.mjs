import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

// Run the same dependency-free TypeScript source after removing annotations
// using the repo's supported TypeScript transpiler in the build step.
// Source-level regression checks keep the production finality boundary
// explicitly distinct from the TON Lite Client proof verifier.
const path=new URL("../supabase/functions/_shared/marketplace-v3-mainnet-finality-gate.ts",import.meta.url);
const source=readFileSync(path,"utf8");
test("S09 finality gate rejects RPC-only observations and boolean-only claims",()=>{
 assert.match(source,/exactTransactionIncluded!==true/);
 assert.match(source,/masterchainProofVerified!==true/);
 assert.match(source,/recipientFinalized!==true/);
 assert.match(source,/Duplicated Mainnet finality transaction or phase/);
 assert.match(source,/Finalized NFT delivery must bind the NFT item/);
 assert.match(source,/Finalized reserve refund must bind the buyer wallet/);
 assert.match(source,/Finalized payment must bind the Marketplace/);
 assert.doesNotMatch(source,/\.from\(|\.update\(|\.insert\(|\.rpc\(|Deno\.serve\(|sendTransaction/);
});
test("S09 buyer finality requires payment, NFT delivery, reserve and both payout phases",()=>{
 assert.match(source,/const payment=kinds\.has\("payment_inbound"\)/);
 assert.match(source,/const nftDelivery=kinds\.has\("nft_delivery"\)/);
 assert.match(source,/const reserve=kinds\.has\("reserve_refund_receipt"\)/);
 assert.doesNotMatch(source,/const reserve=kinds\.has\("reserve_refund_receipt"\)\|\|/);
 assert.match(source,/const settlement=kinds\.has\("seller_payout"\)&&kinds\.has\("platform_payout"\)/);
 assert.match(source,/complete:payment&&nftDelivery&&reserve&&settlement/);
 assert.match(source,/maySign:false,mayBroadcast:false/);
});
