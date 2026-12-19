# R6.1 baseline inventory and shared security integration preparation

Status: STARTED / INVENTORY IN PROGRESS, 2026-12-18. Production NO_GO. No R6.2 implementation in this commit.

## Frozen references and evidence

- Accepted R5 engineering baseline: `757c428ca3681da2249b9cabbcc2e6476b25e653`.
- Administrative R5 scope freeze: `06ff97d3516f3aff486f865a9278d731d6204c82`; only the handoff document was added to accepted R5. [Handoff](R5_OFFLINE_SCOPE_FREEZE_R6_HANDOFF_2026-12-18.md).
- Observed main: `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`. Do not merge main, deploy, or presume either tree represents actual production.
- 06ff97d CI [focused](https://github.com/jill0010/ton-marketplace/actions/runs/50303167761) and [full](https://github.com/jill0010/ton-marketplace/actions/runs/50303167748): all 7 jobs succeeded, no failed/skipped steps. Actual logs: 37 static checks, 53 observed PostgreSQL lock waits, 143 frontend Deno, 16 browser assertions, 45 unchanged historical migrations, three accepted business groups, final 64 workspace RPC ACLs and forced disposable DB cleanup. Admin OIDC 7 scenarios including 5 observed waits. JSR advisory coverage not verified. No real-device or production acceptance implied.

## 1. Exact tree inventory

Both recursive trees were non-truncated. Main has 1051 tracked blob paths; security has 2225. Relative to main, security-only 1176, main-only 2, same-path differing blob 115; comparison does not establish ancestry, semantic compatibility or safe merge order. Main-only paths: `docs/operations/V4_ADS_PRODUCTION_EVIDENCE_2026-12-09.md`, `public/Freegment：你的资产，你的自由.png`. Retain both until reviewed; do not delete evidence. [Machine-readable baseline diff and source index](R6_1_BASELINE_INDEX.json) contains every differing path and exact blob hashes, plus indexed frontend, Edge, shared, SQL, contract and CI paths. Source index counts: frontend 166; edge 61; edge_shared 74; operations 263; migrations 45; contract_sources 167; ci 187; r5_candidate 188. This is file-level inventory, not full semantic authorization coverage.

## 2. Six asset paths (source-grounded initial map)

Paths below are from the security reference, not claims of deployed capabilities.

| Asset | Existing entry and downstream paths | Admission/delivery boundary and gap |
|---|---|---|
| Collectible username | src/App.tsx /username/:username and /product/:id; src/pages/AssetsPage.tsx, PublishPage.tsx, ProductPage.tsx; src/hooks/useNftListing.ts -> nft-wallet-assets, publish-nft-product, marketplace-v2-state; marketplace-v3-mainnet-purchase-intent; src/lib/nftAuction.ts -> v4-nft-auctions | Official collection/item and current owner; exact name/item mapping; chain evidence and escrow. V4 hard listing gate remains; asset-specific final acceptance R7. |
| +888 collectible number | Same collectible discovery/listing/purchase and auction entrypoints, type phone_number; src/lib/formatTelegramNumber.ts; supabase/functions/_shared/telegram-nft-validation.ts | Official number/item mapping, current owner, privacy and no login codes. R7; common wallet identity does not authorize ownership. |
| Gift | Same collectible paths, type gift; src/hooks/useGiftPublicDetails.ts, src/components/GiftDetailMedia.tsx, supabase/functions/gift-public-details/index.ts; ProductPage distinguishes missing public NFT history | Discovery/metadata not custody or transfer authority; distinguish exported NFT and Telegram-native gift. Native transfer capability not established; R8. |
| Channel | /offchain, /channels/:chatId, /channels/orders, /channels/recipient/:orderId, /channels/intent-recipient; OffchainAssetsPage, OffchainMarketPage, OffchainOrdersPage, OffchainRecipientPage, OffchainIntentRecipientPage, OffchainPurchaseIntent; telegram-login.ts and v4-telegram-login/index.ts -> source SQL offchain channels/orders/delivery/P2-P3, v4-offchain-catalog, observer, delivery workers | Exact chat ID, verified actor/session/version and independent owner observation. R5 candidate readers/intents/wallet seller operations accepted; remaining legacy and indirect calls R6. No payment or transfer. |
| Group | Same offchain UI with chat_type=supergroup; v4-offchain-native-import.sql, v4-offchain-group-trade.sql and group policy; group draft/save regression in business-wallet-channel-scope.test.sql | Group-specific capability/permissions and ownership evidence. Default-off gate retained; do not treat channel delivery as sufficient for group. |
| Bot | Approved architecture requires distinct bot adapter. Existing channel business bots and customer mini-app/administration bot paths do not prove a tradable bot asset adapter. No independent Bot asset trading route identified in the inspected route/asset type and tree evidence. | Explicit capability gap; supported ownership transfer, exact bot identity and independent final evidence must be designed/reviewed before any admission. Do not accept possession of token as ownership. |

Preserve approved FREEGMENT_SHARED_SECURITY_ARCHITECTURE.md and R7/R8/R9 scope. Bot absence is a preliminary finding, not an exhaustive assertion that no relevant code exists.

## 3. Shared module and authorization interface inventory

| Security contract | Candidate/current source anchors | R6 integration question |
|---|---|---|
| Native actor/session/AAL and async continuity | src/lib/admin-native-scope.ts, admin-operation-scope.ts, anonymous-operation-scope.ts, wallet-auth-scope.ts, telegram-login.ts; src/hooks/useTelegramChildFence.ts | Bind exact observed session, identity revision, operation scope, generation and token; client checks never grant server authority. |
| Browser concurrency and revocation | src/lib/strict-auth-lock.ts, browser-auth-lock.ts, admin-auth-coordination.mjs, admin-session-recovery.ts; R5 SDK fixtures | Maintain strict SDK lock plus separate operation lock; no fallback or retry of mutation. |
| Wallet identity | src/hooks/useVerifiedTonWallet.ts, useMarketplaceWallet.ts; src/lib/marketplace-wallet-login.ts, offchain-isolated-wallet.ts, offchain-device-session.ts; ton-proof-challenge/verify/status; _shared/auth.ts, wallet-identity-migration.ts | Identity-only proof, exact wallet/network, expiry, isolated storage; do not collapse physical proof or asset ownership. |
| Telegram lifecycle and account profile | v4-telegram-login/index.ts; tests/r5-revocation-candidate/oauth-locked.review.sql, lifecycle-owners.review.sql, profile-scope.review.sql, business-reader-scope.review.sql, business-intent-scope.review.sql, business-wallet-channel-scope.review.sql | Restricted owners, exact revision guard and native session lock; reconcile candidate overlays vs operational SQL and Edge rollout together. |
| Administrator admission | AdminRoute, AdminShell, AdminSessionProvider, AdminWorkspaceAuthority, src/lib/admin-wallet-admission.ts, admin-workspace-context.ts, admin-workspace-rpc.ts; _shared/admin-wallet-business.ts and admin-product-management-policy.ts; v4-ops-* and admin-center SQL | AAL2/root/employee/parent order isolation, RPC whitelist, native session revocation; inspect effective role matrix and exact source. |
| Object/asset authority | useNftListing, _shared/telegram-nft-validation.ts, marketplace-v4-listing-receipt.ts, nft-auction-eligibility.ts; offchain admission registry, purchase-intents, order candidate SQL | Bind actor/session/network/asset kind and immutable object ID, action, order and revision. |
| Money, evidence and release | _shared/ton-amount.ts, marketplace-v4-sale-terms.ts, marketplace-v4-release.ts, payment verification and reconciliation; P3.2-P3.6 SQL; R1-R4 evidence | Integer precision, idempotency, independent chain/Telegram evidence; no signing or settlement enabled by identity. |
| Adjacent non-asset operations | v4-customer-mini-app, v4-ads, v4-negotiation, premium/manual product and admin services | Inventory shared auth boundaries; don't conflate their domain authority with collectible trade authorization. |

## 4. Original direct dependency register and observed indirect edges

Original inventory (27) is historical pre-overlay inventory, not a complete current graph. 5 closed old OAuth entrypoints (v4_telegram_login_start, claim, finish, finish_profile, logout); 10 accepted direct candidate business interfaces (read_intent, read_payment_attempt, list_payment_attempts, prepare_intent, preview_intent_recipient, confirm_intent_recipient, link_account, wallet_assets, save, delist; prefix v4_offchain_). Two accepted indirect interfaces: v4_offchain_issue_intent_code and v4_offchain_save_linked. These are candidate SQL evidence, not production installations.

| Original outstanding signature | Source / initial related callers |
|---|---|
| v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid) | v4-offchain-orders.sql and later overlays; find effective replacement and all callers |
| v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid) | v4-offchain-delivery.sql; v4-telegram-login/index.ts |
| v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid) | v4-offchain-delivery.sql; v4-telegram-login/index.ts |
| v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid) | v4-offchain-delivery.sql; trace request_pilot_cancel and final versions |
| v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text) | v4-telegram-login/test-wallet-proof.ts; P3.4 SQL and lifecycle overlay |
| v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) | same handler; restricted owner candidate already exists, reconcile rather than duplicate |
| v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text) | v4-offchain-testnet-pilot.sql; v4-telegram-login/index.ts |
| v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text) | v4-offchain-payment-eligibility.sql; payment-eligibility.ts; indirect issue_eligibility_review/consume_eligibility_review, claim_payment_attempt/read_payment_fixture |
| v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text) | v4-offchain-payment-attempts.sql; trace final atomic claim/record routes |
| v4_offchain_native_import_allowed(text) | v4-offchain-native-import.sql, native-import-policy.sql; native_import -> allowed; trace bot/worker callers |
| v4_auction_alert_preference(text,uuid,uuid,boolean) | v4-nft-auctions-customer-alerts.sql; trace preference caller and wallet ownership |
| v4_auction_queue_customer_alerts() | same SQL; trace queue, claim, finish and worker delivery |

Observed dynamic Edge dispatch: v4-telegram-login/index.ts lines 67,72,77,84,88 route RPC names through adapters, line 242 chooses save or save_linked. Adapter source anchors under that directory: purchase-intent.ts (prepare/read/issue/preview/confirm), payment-eligibility.ts (snapshot/issue review), payment-attempt-recovery.ts (list), payment-fixture-claim.ts (read fixture/claim verified fixture), test-wallet-proof.ts (issue/consume). SQL payment eligibility lines 82 and 101 call snapshot; payment attempts lines 36 and 116 call snapshot; native import line 41 calls allowed. Auction alert claim also references Telegram identities: inspect effective definition/role and worker call graph; do not assume the original 27 covers it. Full signatures and effective privilege verification across final assembled definitions, dynamic calls, aliases, triggers, workers and inherited grants remain OPEN. No new migrations or tests executed against real DB.

## 5. Duplicate and inconsistent boundary candidates

- PublishPage and AssetsPage both perform NFT wallet discovery; useNftListing also invokes discovery and listing state. Extract only after comparing semantics, not by blindly replacing.
- ProductPage includes V2, V3 testnet, V3 mainnet and V4 submission/status pathways; preserve version-specific contract admission, distinguish display/read-only and mutation operations.
- telegram-login.ts has call/callBound/callTelegramPage; source line 28 telegramIdentityAction calls call with observed identity revision but obtains session via current SDK lookup. anonymous-operation-scope.ts line 23 telegramPageKey omits verified_at. These are source-grounded continuity gaps for review, not proven exploit or failed regression; exact same-ID newer revision and stale native-session tests needed.
- nftAuction.ts line 6 ensureAnonymousSession before invoke; compare generation/pinned bearer and object scope to the scoped business calls, not proof of unauthorized execution.
- Wallet proof, customer mini-app and admin wallet-step flows differ in authority and scope; retain separate purposes while factoring validated primitives.
- Historical SQL redefinitions (orders/delivery, native/group save and R5 candidate overlays) require actual installed-source inventory, no old-definition restoration.

## 6. Prioritized risk and proposed R6.2 order

| Priority | Risk / acceptance requirement | Owner sequence |
|---|---|---|
| P0 | Old identity and native session admission, exact revision, service role ACL, candidate/operational source mismatch; positive and negative regression required | R6.2-A shared contracts and deployment-independent installation design |
| P0 | Order/recipient/delivery object mismatch, stale or foreign session, recipient name conflict; no real orders or money | R6.2-B reservation/cancel/bind/delivery |
| P0 | Test-wallet proof reuse, cross-order/asset/action eligibility, consume/record atomicity, locking order; nonpayable synthetic fixtures only | R6.2-C challenge/pilot/eligibility/attempt and indirect graph |
| P1 | Native import and auction subscription/queue/claim identity continuity and ownership; default gates remain | R6.2-D native and auction adapters |
| P0 | Collectible V2/V3/V4, admin, mini-app and common gateway cross-asset/session isolation; retain hard V4 listing gate | R6.2-E reconcile all six adapters plus common callers; R6.3 integrated checks |
| P0 | Real device, live chain proof, independent signer/observer, immutable evidence and production authorization unverified | Separate existing release blockers, never inferred from R6.1 |
| P1 | Dependency advisory gaps, lint inventory and dynamic call graph incomplete | R6.1 inventory and R6.2/R6.3 dispositions, no silent waiver |

R6.1 exit remains the fixed handoff condition: six asset paths and common modules inventoried, authorization entrypoints and duplicate paths reviewed, original 27 reconciled against final assembled source and ACL, indirect call coverage and gaps explicitly recorded, risk matrix and sequence accepted. This initial inventory records path/hash baseline and selected source-level observations; it is not yet a complete semantic inventory or permission to start R6.2. Next close the bounded remaining inventory (all business Edge/worker/SQL dispatch paths and final catalog reconciliation) without implementing business changes. Any unsupported capability is documented, not implemented during R6.1.

All eight release blockers and 12 device cases unchanged. No main merge, production DB write, deployment, live signature/payment, ownership transfer, recovery email/password change or transaction. Synthetic-only future CI. No new R5 scope.
