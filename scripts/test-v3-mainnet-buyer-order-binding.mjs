import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const edge=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-order-status/handler.ts",import.meta.url),"utf8");
const page=readFileSync(new URL("../src/pages/ProductPage.tsx",import.meta.url),"utf8");

test("S09 order view matches Mainnet buyer and selected Marketplace product",()=>{
 assert.match(edge,/Object\.keys\(body\)\.length !== 3/);
 assert.match(edge,/\.eq\("buyer_wallet_raw", buyerRaw\)/);
 assert.match(edge,/\.eq\("chain_product_id", body\.product_id\)/);
 assert.match(edge,/data\.buyer_wallet_raw !== buyerRaw/);
 assert.match(edge,/maySign: false, mayBroadcast: false/);
});
test("S09 customer page requests buyer-bound read-only order status",()=>{
 assert.match(page,/buyer_address: buyerAddress\.toRawString\(\)/);
 assert.match(page,/buyerWallet\.account\.chain !== "-239"/);
 assert.match(page,/buyer-specific order progress/);
 assert.match(page,/!Address\.parse\(tonConnectUI\.wallet\.account\.address\)\.equals\(buyerAddress\)/);
});

test("S09 customer can view separated Mainnet settlement preparation progress",()=>{
 assert.match(edge,/marketplace_v3_mainnet_settlement_progress/);
 assert.match(edge,/settlement_progress: preparation\?\.stage \?\? null/);
 assert.match(edge,/!\["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"\]/);
 assert.match(page,/mirror\.settlement_progress === "submission_uncertain"/);
 assert.match(page,/mirror\.settlement_progress === "vault_observed_unfinalized"/);
 assert.match(page,/finality not established/);
});

test("S09 customer checkout release is server-gated and checked before wallet submission",()=>{
 const readOnly=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 assert.match(readOnly,/V3_MAINNET_CUSTOMER_PURCHASE_ENABLED/);
 assert.match(readOnly,/V3_MAINNET_RELEASE_APPROVED/);
 assert.match(readOnly,/checkout_enabled:checkoutAllowed/);
 assert.match(readOnly,/V3_MAINNET_S09_ACCEPTANCE_PASSED/);
 assert.match(readOnly,/V3_MAINNET_COORDINATOR_ADDRESS/);
 assert.match(readOnly,/V3_MAINNET_ESCROW_ADDRESS/);
 assert.match(readOnly,/pinnedProduction/);
 assert.match(page,/release\.checkout_enabled !== true/);
 assert.match(page,/!v3MainnetReleaseRef\.current/);
});

test("S09 real purchase acceptance only enables product #1 with explicit settlement readiness",()=>{
 const readOnly=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 assert.match(readOnly,/V3_MAINNET_S09_SINGLE_ORDER_PURCHASE_ENABLED/);
 assert.match(readOnly,/V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY/);
 assert.match(readOnly,/s09AcceptanceProductReady\(marketplace, apiKey\)/);
 assert.match(readOnly,/orderIdForProductV2/);
 assert.match(readOnly,/release_scope:checkoutAllowed \? "public"/);
 assert.match(page,/release\.release_scope === "s09_single_order"/);
 assert.match(page,/request\.messages\[0\]\.amount !== "210000000"/);
 assert.match(page,/data\.release_scope === "s09_single_order" && chainProductId === "1"/);
 assert.match(page,/const enabled = acceptanceOnly \|\| publicRelease/);
 assert.match(page,/setV3MainnetCheckoutEnabled\(enabled\)/);
});

test("S09 buyer order monitoring survives refresh and awaits chain indexing without paying again",()=>{
 assert.match(page,/function pendingMainnetPurchaseKey\(\)/);
 assert.match(page,/window\.localStorage\.getItem\(key\) === null/);
 assert.match(page,/void v3MainnetRefresh\.current\(\)/);
 assert.match(page,/setV3MainnetOrderWatching\(locallyPending\)/);
 assert.match(page,/Do not pay again; this page will keep checking/);
 assert.match(page,/const lockKey = pendingMainnetPurchaseKey\(\)/);
});

test("S09 Mainnet purchase checks current wallet and on-chain listing again after backend release",()=>{
 assert.match(page,/product\.deliveryMode !== "escrow"/);
 assert.match(page,/const finalWallet = tonConnectUI\.wallet/);
 assert.match(page,/const finalObservation = await readV3MainnetProductOrder\(productId, contract\)/);
 assert.match(page,/lockKey !== pendingMainnetPurchaseKey\(\)/);
 assert.match(page,/window\.localStorage\.getItem\(lockKey\) !== null/);
 assert.match(page,/Mainnet listing or wallet changed; payment request cancelled/);
 assert.match(page,/Mainnet quote ready/);
});

test("S09 Mainnet customer release rereads deployed Marketplace configuration",()=>{
 const source=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 assert.match(source,/async function checkoutContractsConfigured\(/);
 assert.match(source,/\["purchaseSchemaVersionV3", 3n\]/);
 assert.match(source,/\["escrowConfiguredV2", -1n\]/);
 assert.match(source,/\["treasuryConfiguredV2", -1n\]/);
 assert.match(source,/\["marketplaceReserveCoordinatorConfiguredV3", -1n\]/);
 assert.match(source,/await checkoutContractsConfigured\(marketplace, apiKey\)/);
 assert.match(source,/return checks\.every\(Boolean\)/);
});

test("S09 Mainnet checkout uses per-order Vault readiness rather than one global Vault",()=>{
 const readOnly=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 assert.match(readOnly,/V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY/);
 assert.match(readOnly,/const identityValues = \[configuredCoordinator, configuredEscrow, configuredTreasury\]/);
 assert.doesNotMatch(readOnly,/const configuredVault = Deno\.env\.get\("V3_MAINNET_VAULT_ADDRESS"\)/);
 assert.match(readOnly,/V3_MAINNET_S09_ACCEPTANCE_PASSED/);
 assert.match(readOnly,/V3_MAINNET_RELEASE_APPROVED/);
 assert.match(readOnly,/await checkoutContractsConfigured\(marketplace, apiKey\)/);
});

test("S09 pending buyer does not claim an unindexed order belongs to this wallet",()=>{
 assert.match(page,/const locallyAttempted = localKey !== null/);
 assert.match(page,/mirror\.network === "mainnet" && mirror\.found === false/);
 assert.match(page,/setV3MainnetOrderWatching\(true\)/);
 assert.match(page,/It may belong to another buyer or indexing may be delayed/);
 assert.match(page,/Do not pay again; monitoring will continue/);
});


test("S09 sold V3 listings retain order details but cannot be purchased again",()=>{
 const service=readFileSync(new URL("../src/services/products.ts",import.meta.url),"utf8");
 const productType=readFileSync(new URL("../src/types/product.ts",import.meta.url),"utf8");
 assert.match(service,/\.in\("status", \["listed", "sold"\]\)/);
 assert.match(service,/status: item\.status as "listed" \| "sold"/);
 assert.match(productType,/status: "listed" \| "sold"/);
 assert.match(page,/product\.status !== "listed" \|\| product\.deliveryMode !== "escrow"/);
 assert.match(page,/product\.status==="listed" && \(isSeller \?/);
 assert.match(page,/Sold — new purchases are closed/);
 assert.match(page,/if \(v3MainnetQuoteBusy \|\| !product \|\| product\.status !== "listed"\) return/);
 assert.match(page,/onClick=\{\(\)=>void submitV3MainnetPurchase\(\)\} disabled=\{displayPrice===null\|\|!v3MainnetCheckoutEnabled\|\|v3MainnetQuoteBusy\|\|v3MainnetOrderWatching\}/);
 assert.match(page,/if \(product\.status === "sold" && !isSeller\) void v3MainnetRefresh\.current\(\)/);
 assert.match(page,/\{!isSeller && v3MainnetOrderPhase && \(/);
 assert.match(page,/setV3MainnetOrderPhase\(fullyFinalized \? "completed"/);
 assert.doesNotMatch(page,/onClick=\{\(\) => void readV3MainnetOrderStatus\(\)\}/);
});


test("S09 buyer-specific index lag does not terminate pending wallet order monitoring",()=>{
 assert.match(page,/mirror\.found === false\) \{\s*setV3MainnetOrderWatching\(true\)/);
 assert.match(page,/Do not pay again; monitoring will continue/);
 assert.match(page,/A found:false projection cannot distinguish those cases/);
});


test("S09 buyer order progress never presents another wallet's order as verified",()=>{
 assert.match(page,/let buyerOrderVerified = false/);
 assert.match(page,/buyerOrderVerified = true/);
 assert.match(page,/if \(!buyerOrderVerified\) \{/);
 assert.match(page,/setV3MainnetOrderWatching\(locallyAttempted\)/);
 assert.match(page,/no order is verified for your connected wallet/);
 assert.match(page,/setV3MainnetOrderWatching\(!completed\)/);
});

test("S09 buyer monitoring does not restart on unrelated product-object refreshes",()=>{
 assert.match(page,/\[id, product\?\.id, product\?\.status, walletAddress, tonConnectUI\.wallet\?\.account\.chain, isSeller\]/);
 assert.match(page,/setV3MainnetOrderWatching\(!completed\)/);
 assert.match(page,/never\s*\n\s*\/\/ clears the durable payment-attempt lock/);
});


test("S09 customer checkout blocks a second preview and wallet request while an earlier purchase remains uncertain",()=>{
 assert.match(page,/const pendingAttemptKey = pendingMainnetPurchaseKey\(\)/);
 assert.match(page,/pendingAttemptKey && window\.localStorage\.getItem\(pendingAttemptKey\) !== null/);
 assert.match(page,/const existingAttemptKey = pendingMainnetPurchaseKey\(\)/);
 assert.match(page,/existingAttemptKey && window\.localStorage\.getItem\(existingAttemptKey\) !== null/);
 assert.match(page,/Purchase already attempted for this wallet\. No new payment was requested/);
 assert.match(page,/setV3MainnetOrderWatching\(true\)/);
 assert.match(page,/No new payment was requested; check the existing order below/);
});

test("S09 Vault observation updates Mainnet customer settlement phase without declaring finality",()=>{
 const admin=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(admin,/effectiveStage === "vault_observed_unfinalized"/);
 assert.match(admin,/\.update\(\{ settlement_state: "observed", updated_at:/);
 assert.match(admin,/\.in\("payment_state", \["observed", "finalized"\]\)/);
 assert.match(admin,/\.in\("settlement_state", \["unverified", "pending"\]\)/);
 assert.match(admin,/\["observed", "finalized"\]\.includes\(String\(latest\.data\?\.settlement_state\)\)/);
 assert.doesNotMatch(admin,/\.update\(\{ settlement_state: "finalized"/);
 assert.match(admin,/finalized: false, maySign: false, mayBroadcast: false/);
 assert.match(page,/mirror\.settlement_state === "finalized"/);
});

test("S09 buyer completion only follows a consistent finalized order projection",()=>{
 assert.match(edge,/data\.settlement_state === "observed"/);
 assert.match(edge,/preparation\?\.stage !== "vault_observed_unfinalized"/);
 assert.match(edge,/data\.settlement_state === "finalized"/);
 assert.match(edge,/data\.payment_state !== "finalized"/);
 assert.match(edge,/data\.nft_delivery_state !== "finalized"/);
 assert.match(edge,/data\.reserve_state !== "refunded"/);
 assert.match(edge,/data\.reserve_state === "refunded"/);
 assert.match(page,/mirror\.reserve_state === "refunded"/);
 assert.doesNotMatch(page,/\["refunded", "settled"\]\.includes\(mirror\.reserve_state\)/);
 assert.match(edge,/const completed = data\.payment_state === "finalized"/);
 assert.match(edge,/completed, settlement_progress: preparation\?\.stage \?\? null/);
 assert.match(page,/mirror\.settlement_state === "finalized"/);
});

test("S09 customer completion requires independently finalized buyer refund and payout receipts",()=>{
 assert.match(edge,/if \(completed\) \{/);
 assert.match(edge,/V3_MAINNET_TREASURY_ADDRESS/);
 assert.match(edge,/\.from\("marketplace_v3_mainnet_receipts"\)/);
 assert.match(edge,/\.eq\("order_id", String\(data\.id\)\)/);
 for(const kind of ["payment_inbound","nft_delivery","reserve_refund_receipt","seller_payout","platform_payout"])
  assert.ok(edge.includes('["'+kind+'",'),"Missing finality receipt: "+kind);
 assert.match(edge,/receipt\.recipient_finalized !== true/);
 assert.match(edge,/kind === "reserve_refund_receipt"/);
 assert.match(edge,/refundAmount <= 0n \|\| refundAmount > 200000000n/);
 assert.match(edge,/receipt\.tx_success !== true/);
 assert.match(edge,/receipt\.tx_hash !== data\.payment_tx_hash/);
 assert.match(edge,/receipt\.tx_hash !== data\.nft_delivery_tx_hash/);
 assert.match(edge,/Missing or ambiguous Mainnet finality receipt/);
 assert.match(edge,/uniqueTransactions\.has\(tx\)/);
 assert.doesNotMatch(edge,/\.update\(\{\s*settlement_state: "finalized"/);
});

test("S09 buyer rejects server-versus-client Mainnet completion disagreement",()=>{
 assert.match(page,/typeof mirror\.completed === "boolean"/);
 assert.match(page,/const fullyFinalized = mirror\.payment_state === "finalized"/);
 assert.match(page,/mirror\.completed !== fullyFinalized/);
 assert.match(page,/completed = fullyFinalized/);
});

test("S09 Mainnet reconciler keeps observed NFT deliveries in the pending scan",()=>{
 const admin=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 assert.match(admin,/\.in\("nft_delivery_state", \["unverified", "observed"\]\)/);
 // Chain status 3 (sold) and 5 both require independent NFT-owner equality;
  // only an observed delivery is persisted, never finalized.
  assert.match(admin,/\["3", "5"\]\.includes\(status\) && order\.nft_delivery_state === "unverified"/);
  assert.match(admin,/nftOwner\.toRawString\(\)\.toLowerCase\(\) === order\.buyer_wallet_raw/);
  assert.match(admin,/nft_delivery_state: "observed"/);
  assert.doesNotMatch(admin,/nft_delivery_state: "finalized"/);
 assert.match(admin,/recipient_finalized: false/);
 assert.doesNotMatch(admin,/\.eq\("nft_delivery_state", "unverified"\)\s*\.order\("last_observed_at"/);
});

test("S09 buyer read-only order status resolves its own Vault without authorizing purchase",()=>{
 const edgeReadonly=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 const client=readFileSync(new URL("../src/lib/marketplaceV3MainnetReadonly.ts",import.meta.url),"utf8");
 assert.match(edgeReadonly,/"marketplaceReserveVaultV3"/);
 assert.match(edgeReadonly,/const WITH_ORDER_ID = new Set\(\["marketplaceReserveStatusV3", "marketplaceReserveVaultV3"\]\)/);
 assert.match(client,/readGetter\("marketplaceReserveVaultV3", orderId\)/);
 assert.match(client,/decodeV3MainnetOrderVaultStack\(vault\.stack\[0\]\)/);
 assert.match(client,/vaultAddress: string \| null/);
 assert.match(client,/slice\.remainingBits !== 0 \|\| slice\.remainingRefs !== 0/);
 assert.match(client,/paymentVerified: false/);
 assert.match(client,/purchaseAuthorized: false/);
});

test("S09 release pins all four newly deployed contracts, escrow and treasury",()=>{
 const source=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 for(const address of [
   "EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg",
   "EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC",
   "EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh",
   "EQAbPtigEL6T_VyRjCObc68QxIQVbiSifLczGDCLrN7GH3ze",
 ])assert.ok(source.includes(address),"Missing newly deployed Mainnet binding: "+address);
 assert.match(source,/V3_MAINNET_VERIFIER_ADDRESS/);
 assert.match(source,/marketplace\.equals\(PINNED_MAINNET\.marketplace\)/);
 assert.match(source,/identityValues\.every\(\(value, index\) => Address\.parse\(value!\)\.equals\(expectedIdentities\[index\]\)\)/);
 const stage=readFileSync(new URL("../contracts/marketplace/deploy/stage-v3-mainnet-settlement.sh",import.meta.url),"utf8");
 assert.match(stage,/0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40/);
 assert.match(stage,/refuse automatic migration/);
 assert.match(stage,/mode:'assemble-only'|mode.*assemble-only/);
});

test("S09 Mainnet indexed settlement discovery excludes progressed orders and prioritizes fresh pending orders",()=>{
 const admin=readFileSync(new URL("../supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts",import.meta.url),"utf8");
 const discovery=admin.slice(admin.indexOf("if (discover) {"),admin.indexOf("if (progress) {"));
 assert.ok(discovery.length>200,"Mainnet settlement candidate discovery branch exists");
 assert.match(discovery,/\.in\("payment_state",\["observed","finalized"\]\)/);
 assert.match(discovery,/\.in\("settlement_state",\["unverified","pending"\]\)/);
 assert.match(discovery,/\.order\("updated_at",\{ascending:false\}\)/);
 assert.match(discovery,/\.order\("chain_order_id",\{ascending:false\}\)\.limit\(20\)/);
 assert.match(discovery,/maySign:false,mayBroadcast:false/);
 assert.doesNotMatch(discovery,/\.update\(|\.delete\(|\.insert\(/);
});


test("S09 replacement checkout binds the exact relisted NFT, seller, escrow and catalog UUID",()=>{
 const ro=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 const intent=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts",import.meta.url),"utf8");
 assert.ok(ro.includes("matchesAcceptanceAddress(product[1], S09_ACCEPTANCE_SELLER)"));
 assert.ok(ro.includes("matchesAcceptanceAddress(product[2], S09_ACCEPTANCE_NFT)"));
 assert.ok(ro.includes("number(product[4]) === 1n"));
 assert.ok(intent.includes("68174374-e52e-46d3-9a71-e1c4180498d9"));
 assert.ok(intent.includes("x.product_uuid!==S09_RELIST_PRODUCT_UUID"));
 assert.ok(intent.includes("Address.parse(catalog.nft_item_address).equals(S09_RELIST_NFT)"));
});


test("S09 wallet callback loss does not block buyer order monitoring or unlock another payment",()=>{
 const lock=page.indexOf('state: "wallet-requested"');
 const monitor=page.indexOf("setV3MainnetOrderWatching(true)",lock);
 const send=page.indexOf("tonConnectUI.sendTransaction(request, { modals: []",lock);
 assert.ok(lock>=0&&monitor>lock&&send>monitor);
 assert.ok(page.includes("Wallet acknowledgement timed out"));
 assert.ok(page.includes("if (timer !== undefined) clearTimeout(timer)"));
});


test("S10 public checkout supports arbitrary valid uint64 product IDs without widening restricted S09",()=>{
 const source=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-readonly/index.ts",import.meta.url),"utf8");
 const start=source.indexOf("      const publicQuery = fields.length === 1;");
 const end=source.indexOf("      if (!publicQuery && !productQuery)",start);
 assert.ok(start>=0&&end>start);
 const classifier=new Function("input","S09_ACCEPTANCE_PRODUCT_ID",
  "const fields=Object.keys(input);"+source.slice(start,end)+
  "return {valid:publicQuery||productQuery,single:singleOrderQuery};");
 for(const id of ["1","2","18446744073709551615"]){
  assert.deepEqual(classifier({method:"checkoutReleaseStatus",product_id:id},"1"),{valid:true,single:id==="1"});
 }
 for(const id of ["0","-1","01","18446744073709551616",1,"","abc"]){
  assert.deepEqual(classifier({method:"checkoutReleaseStatus",product_id:id},"1"),{valid:false,single:false});
 }
 assert.equal(classifier({method:"checkoutReleaseStatus",product_id:"2",extra:true},"1").valid,false);
 assert.match(source,/V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED/);
});

test("S10 public listing and publication both require all existing coordinated release flags",()=>{
 const state=readFileSync(new URL("../supabase/functions/marketplace-v2-state/index.ts",import.meta.url),"utf8");
 const pub=readFileSync(new URL("../supabase/functions/publish-nft-product/index.ts",import.meta.url),"utf8");
 const stateExpr=state.match(/enabled: \((Deno\.env\.get\("V3_MAINNET_S09_RELIST_RELEASE_READY"\)[\s\S]*?)\) \|\|/)[1];
 const pubExpr=pub.match(/const publicListingEnabled = ([\s\S]*?);/)[1];
 assert.equal(stateExpr.replace(/\s+/g,""),pubExpr.replace(/\s+/g,""));
 const flags=["V3_MAINNET_S09_RELIST_RELEASE_READY","V3_MAINNET_S09_ACCEPTANCE_PASSED",
  "V3_MAINNET_RELEASE_APPROVED","V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY",
  "V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED","V3_MAINNET_CUSTOMER_PURCHASE_ENABLED"];
 for(const expr of [stateExpr,pubExpr]){
  const evaluate=new Function("Deno","return ("+expr+");");
  const all=new Set(flags);
  const env={env:{get:key=>all.has(key)?"true":"false"}};
  assert.equal(evaluate(env),true);
  for(const flag of flags){all.delete(flag);assert.equal(evaluate(env),false,flag);all.add(flag);}
 }
 assert.match(state,/V3_MAINNET_S09_RELIST_ENABLED"\) === "true" && isS09AcceptanceListing\(body\)/);
 // V3 retains its six-flag public gate and restricted exception; V4 is
 // a separate route that must reject absent bindings, wrong versions/networks
 // and incomplete release flags before the legacy gate is bypassed.
 const legacyGate=pub.indexOf("if (!v4Request && !publicListingEnabled && !restrictedListingEnabled)");
 const v4Gate=pub.indexOf('if(v4Request&&(!v4||body.chain_version!=="v4-mainnet"||body.network_global_id!==-239||!v4MainnetReleaseReady(k=>Deno.env.get(k))))');
 assert.ok(v4Gate>=0&&legacyGate>v4Gate,"V4 gate must precede legacy gate");
 assert.match(pub,/const v4Request=body\?\.action==="v4-sync-listing";/);
 assert.match(pub,/if\(!v4Request&&body\?\.chain_version==="v4-mainnet"\)/);
 assert.match(pub.slice(v4Gate,legacyGate),/code:"V4_MAINNET_RELEASE_CLOSED"/);
 const release=readFileSync(new URL("../supabase/functions/_shared/marketplace-v4-release.ts",import.meta.url),"utf8");
 const flagExpr=release.match(/return getV4MainnetBinding\(\)!==null&&([\s\S]*?);/)[1];
 const ready=new Function("getV4MainnetBinding","readEnv","return getV4MainnetBinding()!==null&&"+flagExpr+";");
 const v4Flags=["V4_MAINNET_CUSTODY_RECOVERY_ACCEPTED","V4_MAINNET_ASSET_CLASSES_ACCEPTED","V4_MAINNET_CHECKOUT_AND_SETTLEMENT_READY","V4_MAINNET_DATABASE_SYNC_READY","V4_MAINNET_RELEASE_APPROVED"];
 const enabled=new Set(v4Flags);
 const env=key=>enabled.has(key)?"true":"false";
 assert.equal(ready(()=>null,env),false);
 assert.equal(ready(()=>({}),env),true);
 for(const flag of v4Flags){enabled.delete(flag);assert.equal(ready(()=>({}),env),false,flag);enabled.add(flag);}
 assert.match(state,/!binding\|\|!v4MainnetReleaseReady\(k=>Deno.env.get\(k\)\)/);
 for(const check of ["SELLER_WALLET_MISMATCH","COLLECTION_NOT_APPROVED","ESCROW_NOT_CONFIRMED",
  "ESCROW_RECORD_MISMATCH","NFT_NOT_IN_ESCROW","NFT_ITEM_CODE_NOT_APPROVED"])
  assert.ok(pub.includes(check),check);
 // The supported asset set now includes official collectible numbers.
 // Keep all coordinated flags and custody checks above; enforce the exact
 // three-kind mapping, the number collection pin and item-code policy.
 assert.match(pub,/const kindMap: Record<string, number> = \{ username: 1, phone_number: 2, gift: 3 \}/);
 assert.match(pub,/if \(!kind\) return reply\(\{ success: false, error: "Unsupported Telegram NFT type" \}, 400, origin\)/);
 assert.match(pub,/assetType === "phone_number" && collection\.toRawString\(\) !== "0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2"/);
 assert.match(pub,/phone_number: new Set\(\["5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4"\]\)/);
 assert.match(pub,/APPROVED_ITEM_CODE_HASHES\[assetType\]\?\.has\(itemCodeHash\)/);
 assert.match(state,/collection_ready: await collectionReady\(body\.collection_address, body\.kind\)/);
 const hook=readFileSync(new URL("../src/hooks/useNftListing.ts",import.meta.url),"utf8");
 assert.match(hook,/selectedAsset\.type === "phone_number" \? MarketplaceV2AssetKind\.PhoneNumber/);
 const gate=hook.indexOf("if (state.collection_ready !== true)");
 const wallet=hook.indexOf("tonConnectUI.sendTransaction(",gate);
 const pending=hook.indexOf("persistPendingListing(pending)",gate);
 assert.ok(gate>=0&&pending>gate&&wallet>pending,"Collection readiness must precede the listing wallet request");
});

test("NFT custody publication observes chain without waiting for a wallet bridge acknowledgement",()=>{
 const hook=readFileSync(new URL("../src/hooks/useNftListing.ts",import.meta.url),"utf8");
 const assets=readFileSync(new URL("../src/pages/AssetsPage.tsx",import.meta.url),"utf8");
 assert.match(hook,/void withWalletTimeout\(tonConnectUI\.sendTransaction\(/);
 assert.match(hook,/\{ modals: \[\], notifications: \[\] \}/);
 assert.match(hook,/if \(data\.record_status === 1\) \{\s*setWalletConfirmation\(false\)/);
 assert.match(hook,/!observeOnly && custodyReply\.state === "none"/);
 assert.match(assets,/void continueListing\(pending, false, true\)/);
 assert.match(hook,/await advanceListing\(pending, requestId, retryCustody, observeOnly\)/);
});


test("V4 catalog listings never enter V3 or manual checkout and quote cannot authorize payment",()=>{
 const page=readFileSync(new URL("../src/pages/ProductPage.tsx",import.meta.url),"utf8");
 const state=readFileSync(new URL("../supabase/functions/marketplace-v2-state/index.ts",import.meta.url),"utf8");
 assert.match(page,/async function submitV3MainnetPurchase\(\) \{\s*if \(isV4Listing\|\|displayPrice===null\) return/);
 assert.match(page,/async function submitV4MainnetPurchase\(\) \{\s*if\(displayPrice===null\|\|!isV4Listing\|\|!product\|\|product\.status!=="listed"\|\|isSeller\|\|v3PurchaseBusyRef\.current\)return/);
 assert.match(page,/async function startManualCheckout\(\) \{\s*if \(!product \|\| displayPrice===null \|\| product\.status !== "listed" \|\| checkoutBusy \|\| checkout\) return/);
 assert.match(page,/\{isV4Listing \? \(/);
 assert.match(page,/if \(isV4Listing\) return null/);
 const quote=state.slice(state.indexOf('if(body.action==="v4-checkout-quote")'),state.indexOf('if(body.action==="v4-listing-prepare")'));
 assert.ok(quote.includes("matchV4ListingReceipt")&&quote.includes("orderId!==-1n")&&quote.includes("v4MainnetPreflight"));
 assert.ok(quote.includes("checkout_enabled:false,maySign:false,mayBroadcast:false"));
 assert.ok(!quote.includes("sendTransaction")&&!quote.includes(".insert("));
});

test("V4 checkout uses scoped server intent and durable attempt before opening wallet",()=>{
 const page=readFileSync(new URL("../src/pages/ProductPage.tsx",import.meta.url),"utf8");
 const lib=readFileSync(new URL("../src/lib/marketplaceV3MainnetPurchaseSubmit.ts",import.meta.url),"utf8");
 const intent=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts",import.meta.url),"utf8");
 const submit=page.slice(page.indexOf("async function submitV4MainnetPurchase"),page.indexOf("function pendingMainnetPurchaseKey"));
 assert.ok(submit.includes('chain_version:"v4-mainnet"'));
 assert.ok(submit.indexOf("localStorage.setItem(key")<submit.indexOf("tonConnectUI.sendTransaction(request"));
 assert.match(lib,/intent\.checkout_enabled!==true/);
 assert.match(intent,/product_id:productId,marketplace_raw:marketplace\.toRawString\(\)\.toLowerCase\(\)/);
 assert.doesNotMatch(intent,/product_id:productId,marketplace_raw:MAINNET/);
 assert.match(page,/onClick=\{\(\)=>void submitV4MainnetPurchase\(\)\} disabled=\{true\}/);
});

test("W03-B1 production entrypoints serve the actual reviewed handler factories without alternate authority",()=>{
 const status=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-order-status/index.ts",import.meta.url),"utf8");
 const intent=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-purchase-intent/index.ts",import.meta.url),"utf8");
 assert.ok(status.includes('Deno.serve(createOrderStatusHandler({env:key=>Deno.env.get(key),client:createClient,now:Date.now}))'));
 assert.ok(intent.includes('Deno.serve(createPurchaseIntentHandler({env:key=>Deno.env.get(key),client:createClient,now:Date.now,fetcher:fetch,control:v4ControlAllows,signAnchor:buildSignedAnchor}))'));
 assert.match(edge,/await buyerAdmitted\(\)/);
});

test("W03-B3 real V3 handler uses exact opaque catalog snapshot and atomic RPC with no fallback",()=>{
 const intent=readFileSync(new URL("../supabase/functions/marketplace-v3-mainnet-purchase-intent/handler.ts",import.meta.url),"utf8");
 const sql=readFileSync(new URL("../supabase/migrations/20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql",import.meta.url),"utf8");
 assert.match(intent,/db\.rpc\("w03_v3_catalog_snapshot",\{catalog:x\.product_uuid\}\)/);
 const start=intent.indexOf("  // Only the trusted bearer/claims");
 const old=intent.indexOf("  // Existing V4 signed/unsigned route remains");
 assert.ok(start>0&&old>start);
 const atomic=intent.slice(start,old);
 assert.match(atomic,/if\(!v4\)/);
 assert.match(atomic,/const admission=await requireBuyer\(\)/);
 assert.match(atomic,/db\.rpc\("w03_v3_prepare_unsigned"/);
 assert.match(atomic,/expected_catalog_text:catalogSnapshot/);
 assert.match(atomic,/await requireBuyer\(\);\s*if\(atomic\.deadline_seconds/);
 assert.doesNotMatch(atomic,/\.from\(|\.insert\(|signAnchor\(|signed_payload/);
 assert.match(atomic,/maySign:false,mayBroadcast:false/);
 assert.match(sql,/current_setting\('transaction_isolation'\)<>'read committed'/);
 assert.match(sql,/as restrictive for update/);
 assert.match(sql,/security definer set search_path=''/i);
 assert.match(sql,/revoke all on function public\.w03_v3_prepare_unsigned\([^\n]+from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public\.w03_v3_prepare_unsigned\([^\n]+to service_role/);
 assert.doesNotMatch(sql,/alter table %s enable row level security/);
});

test("W03-B3-Read V3 status uses a single exact actor snapshot and no legacy fallback",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261220030000_w03_v3_atomic_order_status_snapshot.sql",import.meta.url),"utf8");
 const branch=edge.slice(edge.indexOf("    // V3 never falls back"),edge.indexOf("      // Existing V4 status path"));
 assert.match(branch,/admin\.rpc\("w03_v3_order_status_snapshot"/);
 assert.match(branch,/JSON\.parse\(observedAdmission!\)/);
 assert.match(branch,/snapshot\.intent\.requester_id!==admittedActor/);
 assert.doesNotMatch(branch,/\.from\(|\.insert\(|\.update\(/);
 assert.match(edge,/preparation=atomicSnapshot!\.progress/);
 assert.match(edge,/receipts=atomicSnapshot!\.receipts/);
 assert.match(sql,/x\.requester_id=a/);
 assert.match(sql,/order by x\.id for share/);
 assert.match(sql,/where x\.id=i\.bound_order_id for update/);
 assert.match(sql,/limit 33 for share/);
 assert.match(sql,/jsonb_array_length\(result->'receipts'\)>32/);
 assert.match(sql,/n:=clock_timestamp\(\);\s*if token_exp<=n/);
 assert.match(sql,/as restrictive for update/);
 assert.match(sql,/revoke all on function public\.w03_v3_order_status_snapshot\([^\n]+from public,anon,authenticated,service_role/);
 assert.match(sql,/grant execute on function public\.w03_v3_order_status_snapshot\([^\n]+to service_role/);
 assert.doesNotMatch(sql,/alter table .*enable row level security/i);
});
