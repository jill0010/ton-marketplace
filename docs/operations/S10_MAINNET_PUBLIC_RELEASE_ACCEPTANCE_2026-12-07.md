# S10 Mainnet public release — production acceptance

**Date:** 2026-12-07 (UTC and Singapore time).  
**Result:** PASSED — public checkout release gate verified. Routine production operations and monitoring begin; continued multi-order operation remains to be demonstrated in live use.

## 1. Release identity and scope

- Repository: [jill0010/ton-marketplace](https://github.com/jill0010/ton-marketplace).
- Production application: https://ton-marketplace-cvj.pages.dev/
- Supabase production project: qmvvlkierfiogituccbo.
- Network global ID: -239 (TON Mainnet).
- Pinned Marketplace: `EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg` / `0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5`.
- Release implementation: [8815f402321170bc8ea4273be2033bd2ec93d80f](https://github.com/jill0010/ton-marketplace/commit/8815f402321170bc8ea4273be2033bd2ec93d80f).
- Previous controlled live-trade acceptance: [S09_MAINNET_LIVE_TRADE_ACCEPTANCE_2026-12-07.md](S09_MAINNET_LIVE_TRADE_ACCEPTANCE_2026-12-07.md), commit [433c4eb](https://github.com/jill0010/ton-marketplace/commit/433c4eb699a06b4c355d516478186c58e9639610).

The release removes the S09 single-seller/single-NFT listing exception as a requirement for public operation, and supports valid uint64 product IDs other than 1 for checkout-release queries. It preserves authenticated wallet identity, authorized collection and item-code policies, escrow and product identity checks, explicit customer wallet authorization, native finality verification, 3/3 signatures and durable wallet/order submission guards. The public listing code permits eligible usernames and gifts, not anonymous phone numbers. A public release response is not proof that a particular product is eligible for purchase.

## 2. CI and deployed Edge Functions

All four release-commit workflow runs reported completed/success:

| Workflow | Run |
|---|---|
| Contracts | [47733089002](https://github.com/jill0010/ton-marketplace/actions/runs/47733089002) |
| Marketplace V3 Mainnet Readiness (Read Only) | [47733089026](https://github.com/jill0010/ton-marketplace/actions/runs/47733089026) |
| Frontend Build | [47733089025](https://github.com/jill0010/ton-marketplace/actions/runs/47733089025) |
| GRAM Payment Functions | [47733089073](https://github.com/jill0010/ton-marketplace/actions/runs/47733089073) |

Production deployment read-back confirmed ACTIVE and exact entrypoint source equality to the release commit:

| Edge Function | Version | JWT verification |
|---|---:|---|
| marketplace-v3-mainnet-readonly | 47 | true |
| marketplace-v2-state | 58 | true |
| publish-nft-product | 63 | true |

The existing completed-order native-finality integration remains deployed in `v3-mainnet-payment-finality` V31 from S09. No new contract deployment was required for S10.

## 3. Wallet availability and production VPS

Operator-supplied authenticated, read-only wallet-gate probe (2026-12-07 02:09:49 UTC / 10:09:49 SGT):

```json
{
  "wallet_available": true,
  "transaction_submitted": false
}
```

The existing wallet lane confirmed availability following the previous order; its historical lock was not deleted.

Operator VPS update transcript (2026-12-07 02:15:41 UTC / 10:15:41 SGT) confirms fast-forward to `8815f402`, backup of runtime configuration, S10 release/acceptance flags applied to the settlement worker and all three signer runtime configurations, and all six services active:

- ton-v3-mainnet-observer.service
- ton-v3-mainnet-signer-relay.service
- ton-v3-mainnet-signer@0.service
- ton-v3-mainnet-signer@1.service
- ton-v3-mainnet-signer@2.service
- ton-v3-mainnet-settlement.service

The first recorded worker poll had ready=0, prepared=0, rejected=0, submitted=0, submissionUncertain=0, recoveryUncertain=0, progressPublished=1, progressDelayed=0 and taskProducer=[].

The worker also logged historical preparation/quorum lock conflicts and continued publishing the earlier `vault_observed_unfinalized` snapshot for order 1. These are not a new settlement attempt or the authoritative current order state. Subsequent database read-back confirmed all four terminal order phases remained unchanged and exactly one historical settlement attempt existed. Preserve the original attempt and wallet-gate history.

## 4. Public checkout release — exact operator evidence

Operator-supplied VPS response received 2026-12-07 02:20:00 UTC (10:20:00 SGT). Request: POST to `https://qmvvlkierfiogituccbo.supabase.co/functions/v1/marketplace-v3-mainnet-readonly`, using the existing public project API credential and origin `https://ton-marketplace-cvj.pages.dev`.

Request body:

```json
{
  "method": "checkoutReleaseStatus",
  "product_id": "2"
}
```

Response:

```text
HTTP Status: 200
```

```json
{
  "success": true,
  "network": "mainnet",
  "checkout_enabled": true,
  "release_scope": "public",
  "maySign": false,
  "mayBroadcast": false
}
```

**Acceptance criterion met:** checkout_enabled=true and release_scope=public for a non-S09 product ID. The read-only endpoint cannot itself sign or broadcast; its false permission fields are expected.

The effective public-release gate passed. The individual secret values were not independently read back. Operational configuration used the existing coordinated production release flags; do not treat this record as a dump of secrets or private credentials.

## 5. Production database read-back

| Evidence | Result |
|---|---|
| Controlled order UUID | d9fc102b-d475-4649-b102-6899a720d3d7 |
| Payment | finalized |
| NFT delivery | finalized |
| Reserve | refunded |
| Settlement | finalized |
| Successful, independently finalized receipt rows | 6 |
| Completed orders on replacement Marketplace | 1 |
| Pending orders on replacement Marketplace | 0 |
| Active escrow listings (all products) | 0 |

S09 verified purchase: 0.21 TON paid; 0.01 TON commodity price; 0.0097 TON seller payout; 0.0003 TON platform payout; 0.2 TON reserve returned. See S09 acceptance record for the receipt lineage. No additional funded transaction was performed for the S10 release verification.

## 6. Operational handoff and limitations

Public checkout is enabled at the server gate. General eligible NFT listing code is deployed, but there were no active escrow listings in the last database snapshot; a fresh public seller listing and live checkout of another product were not executed during this S10 acceptance. The real multi-order workload, concurrent traffic, liquidity/fee budgets, and incident recovery require ongoing observation. Green CI and one successful real trade do not substitute for an independent external security audit or prove every failure case.

Normal next step: list eligible assets through the official application using the seller's own wallet; users authorize their own purchases. Retain the six production services, native proof gates, 3/3 signature mechanism, per-order locks and wallet serialization. Never replay the completed purchase or clear an uncertain attempt merely to advance the queue. If an operational incident requires suspending new checkout, disable `V3_MAINNET_CUSTOMER_PURCHASE_ENABLED` and verify the public release gate is closed; continue reconciliation of existing obligations under the established controls. Preserve previous configurations and evidence for recovery.

No API keys, authorization tokens, mnemonics, private keys, or raw environment files are included in this record. This evidence-only document neither executes a transaction nor changes the production configuration.
