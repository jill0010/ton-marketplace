# P3 isolated candidate — final acceptance archive

Date: 2026-12-17. Branch: `feature/v4-unified`.

Accepted code baseline: [1955165dd70a3d770879b0a6265b3e0f2913b322](https://github.com/jill0010/ton-marketplace/commit/1955165dd70a3d770879b0a6265b3e0f2913b322).

**Candidate CI: PASS. Production release: NO_GO. Production verified: false.** Real payment, real trade, actual delivery notification and automatic refund remain disabled by instruction and candidate design. No production flags, credentials, or database were accessed or changed for this archive. This is a repository-based acceptance record, not an independent audit or evidence of actual deployed configuration.

## Phase acceptance index

Each linked workflow was queried for the exact commit and returned completed/success. Only workflows actually triggered by that commit are listed. Later successful fixes are used as the acceptance baseline where applicable. The original phase documents remain historical.

| Phase | Accepted commit | Scope | Verified workflows | Design record |
|---|---|---|---|---|
| P3.1 | [20ab2b4](https://github.com/jill0010/ton-marketplace/commit/20ab2b41bdf8363460dd99cddc837bf0a866e3ac) | Canonical registry and compiled StateInit cross-check | [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49856085449) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_1_CANONICAL_REGISTRY_CANDIDATE.md) |
| P3.2 | [dfa485c](https://github.com/jill0010/ton-marketplace/commit/dfa485c6fcecdbb0a6d3ba56d101d0d0123c84ea) | Nonpayable eligibility receipts and session revocation checks | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49860276218), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49860276277) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_2_PAYMENT_ELIGIBILITY_CANDIDATE.md) |
| P3.3 | [90588dc](https://github.com/jill0010/ton-marketplace/commit/90588dc61306168eeb2af15c8c56fb87cedc04d1) | Bound signer jobs and compiled payment payload emulator acceptance | [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49869171140) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_3_PAYMENT_AUTHORIZATION_CANDIDATE.md) |
| P3.4 | [e97fd70](https://github.com/jill0010/ton-marketplace/commit/e97fd70e6a3a3e38cbd9c06355e282f15945a433) | Isolated TonConnect proof and immutable attempt recovery | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49892884238), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49892883582) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_4_TONCONNECT_CANDIDATE.md) |
| P3.5 | [19f1065](https://github.com/jill0010/ton-marketplace/commit/19f1065952ba0c1add0a376767a214cf111491bb) | Native historical proof candidate, archive and cross-intent anti-replay | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49903675342), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49903675354) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_5_CHAIN_PROOF_CANDIDATE.md) |
| P3.6 A | [dbfa86b](https://github.com/jill0010/ton-marketplace/commit/dbfa86b11cfe73adfd6016ed961d2aa37c417248) | Atomic isolated candidate order | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49905292676), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49905292714) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_6_ORDER_CANDIDATE.md) |
| P3.6 B | [2ef20ce](https://github.com/jill0010/ton-marketplace/commit/2ef20ceceaefd34034b676a36b0716d910f9d75c) | Dual observation, cancellation safety and cross-asset concurrency | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49989205726), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49989205572) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_6_ORDER_CANDIDATE.md) |
| P3.6 C | [3f29a2e](https://github.com/jill0010/ton-marketplace/commit/3f29a2e8c7c8c5c3405ad591206cdc17a8212f35) | Recovery, reconciliation and notice simulation | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49993815011), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49993814936) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_6_ORDER_CANDIDATE.md) |
| P3.7 A | [d92f50f](https://github.com/jill0010/ton-marketplace/commit/d92f50f1856e7a92db2fe506f48d13f0ddb53a1f) | Cross-module and ACL attack regression | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49996659095), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49996659099) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_7_SECURITY_AUDIT.md) |
| P3.7 B | [1a1c31a](https://github.com/jill0010/ton-marketplace/commit/1a1c31a53902c3500f98e8a45144d1a4de32553b) | Isolated operator role, archive restore and replay candidate | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49998161895), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49998161914) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_7_SECURITY_AUDIT.md) |
| P3.7 final | [1955165](https://github.com/jill0010/ton-marketplace/commit/1955165dd70a3d770879b0a6265b3e0f2913b322) | Final permission matrix, quarantine race, archive recovery regression | [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/50000602158), [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/50000602224) | [record](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_7_FINAL_NO_GO.md) |

## Actual final log observations

Source: [Frontend Build 50000602158](https://github.com/jill0010/ton-marketplace/actions/runs/50000602158), successful disposable PostgreSQL security verification and production frontend build.

```text
2026-12-17T07:26:34.7091227Z P3.4 independent transactions: one durable attempt, immutable nonpayable outcome
2026-12-17T07:26:35.6272050Z P3.5 eight concurrent fixture intents: single hash owner, all eight quarantined
2026-12-17T07:26:35.9843515Z P3.6 nine concurrent attempts for one asset: one isolated candidate, eight blocked
2026-12-17T07:26:36.5207340Z P3.6 twelve concurrent cancellations for one buyer: ten reviews, two blocked
2026-12-17T07:26:37.2793952Z P3.7 final: 24 concurrent reconciliations, 12 isolated, 12 stale rejected, 36 claims retained
```

The final matrix (15 tables, 23 RPC signatures, 2 sequences, 4 roles) passed in the disposable database. The quarantine race includes assertions for one quarantine event in each ledger per candidate, 36 permanent claims, no recreation or new notice after quarantine. This is not a production permission inventory.

Source: [Contracts 50000602224](https://github.com/jill0010/ton-marketplace/actions/runs/50000602224), successful Core verification; historical candidate, unified V4 candidate and Build and Test jobs also succeeded. Observed passed test names: copy/loss/restore/corruption detection; exact block root/file hash and network checks; archive-to-order-to-two-signature-to-review-to-notice-to-quarantine integration. The latter uses actual local hashing and ephemeral Ed25519, synthetic RPC responses, and separate SQL tests. No positive native live-chain payment or external WORM proof was obtained.

## Mandatory release blockers and proposed follow-up sequence

All eight blockers remain NOT VERIFIED. These proposed work packages do not authorize any real transaction or production installation. Review scope and acceptance evidence before any environment change.

| Proposed package | Blocker | Required acceptance |
|---|---|---|
| R1: contract funds safety | p2_4_contract_release_prerequisites | Accounting conservation; exhausted-return recovery and safe migration; malformed/unclassified funds; gas/storage/abuse bounds; winner settlement and safe reopening; independent finality evidence. Emulator first. |
| R2: native proof and replay | native_positive_chain_proof | Exact authenticated historical testnet evidence from an existing authorized fixture; pinned trust root, signed original inputs, exact locators and proof transcripts; independent replay, tamper/fork/staleness denial. Fully offline positive replay remains unverified. Do not create or broadcast a transaction in this work package without separate authorization. |
| R3: independent signing | independent_live_signer_custody | Separate trust domains, key custody, 3/3 independently verified inputs, replay/rotation/revocation and crash drills. No production signing keys in source or CI. |
| R3: independent observation | independent_telegram_observer_services | Two independently administered read-only observers, authenticated exact chat and member observations, contradictory/stale/replay tests. No actual transfer or notification. |
| R4: evidence retention | immutable_external_archive_and_restore | Independently controlled retention-locked storage, manifest anchoring, separate credentials and verified restore drill; local copy is not WORM. |
| R5: wallet device acceptance | physical_wallet_device_acceptance | Explicitly authorized test-only real-device connection and identity proof, expiry, session isolation, rejection and disconnect; no transaction request or broadcast. |
| R6: deployed boundary | production_permissions_and_runtime_flags | Read-only review of actual deployed roles, RLS, API grants, secrets isolation and release flags across current and legacy routes. Generic service retains upstream writes; trusted operator still directly appends candidate metadata. Production least privilege remains unresolved. |
| R7: independent review | independent_final_security_review | Independent reviewer, threat model, incident/recovery drill, complete evidence package and explicit release decision. No automatic switch activation. |

Dependency order: R1 and R2 establish contract/evidence safety; R3 and R4 develop independent custody and evidence durability; R5 and R6 establish client/runtime boundaries; R7 independently reviews all evidence. Parallel source-only tasks may be considered without weakening these gates. No real funds, production changes, or release are authorized by this archive.

## Archive integrity and limitations

The adjacent JSON file is a machine-readable index of verified commit/workflow IDs and selected actual log lines. It does not contain complete raw GitHub logs, native proof BOCs, production records or secrets. GitHub log retention is external; a separate retention-locked evidence repository remains outstanding. The acceptance record references exact tested commits, not the subsequent documentation-only commit. No claim of external immutability or independent certification.

The final candidate report [V4_OFFCHAIN_P3_7_FINAL_NO_GO.md](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_7_FINAL_NO_GO.md) was written before the final CI finished; this archive records the completed result and supersedes only its pending-CI status. The existing [release blockers JSON](https://github.com/jill0010/ton-marketplace/blob/1955165dd70a3d770879b0a6265b3e0f2913b322/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json) remains unchanged. **NO_GO stays mandatory even after all candidate CI passes.**
