# R5 offline scope freeze and R6 handoff — NO_GO

Decision date: 2026-12-18. User-approved scope change: stop indefinitely expanding R5 supplements; close the bounded offline identity/session work and assign full-project business interface integration to R6. This document supersedes the earlier requirement to finish all project-wide caller migrations before starting R6. It does not supersede any production safety gate or waive unresolved identity/security defects.

## 1. Stage boundary and acceptance

R5 offline engineering checkpoint: ACCEPTED AND FROZEN at `757c428ca3681da2249b9cabbcc2e6476b25e653` (branch r5-w5-identity-only).
R5 physical-device acceptance: INCOMPLETE, all 12 cases remain not_run. R5 production acceptance: NOT VERIFIED.
R6.1 baseline inventory and shared-security integration preparation: AUTHORIZED TO START, inventory not yet completed.
Production: NO_GO. No production or staging deployment is authorized.

The bounded R5 offline closeout conditions are:
- Existing 13 offline batch evidence documents retained, with successful batch-13 CI at 8264b06e499a5af37ef6efa72a712ac8384aab0e and supplementary accepted baseline at the exact SHA above.
- Latest two offline workflows and all seven jobs succeed, including wallet proof, identity/session/revocation, real browser synthetic Auth SDK coordination, PostgreSQL assembled security and retained regression tests.
- No tests removed or release controls weakened; original physical checklist, blocker manifest, immutable historical migrations, frozen dependencies and shared architecture retained.
- Unverified physical, external service, production and independent audit evidence remains explicitly open, not inferred from synthetic fixtures.
- Project-wide legacy business caller migrations are tracked in R6 rather than used to expand R5. Reopen R5 only for a specifically demonstrated regression in its frozen identity/session scope; record it once with a reproducible failure and bounded acceptance test. New business integration discoveries belong to R6 or the appropriate existing later stage. Never waive a critical security defect.

This is a repository evidence checkpoint and administrative offline-scope closeout, not an independent immutable external archive, final physical R5 acceptance or permission to release. Retain historical records and all prior failures; do not rewrite their status.

## 2. Evidence index

Batch-13 historical CI: [focused run](https://github.com/jill0010/ton-marketplace/actions/runs/50146672690), [full run](https://github.com/jill0010/ton-marketplace/actions/runs/50146672658), both completed success.

All 13 batch documents are retained in the accepted tree:
- [Batch 1](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH1.md)
- [Batch 2](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH2.md)
- [Batch 3](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH3.md)
- [Batch 4](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH4.md)
- [Batch 5](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH5.md)
- [Batch 6](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH6.md)
- [Batch 7](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH7.md)
- [Batch 8](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH8.md)
- [Batch 9](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH9.md)
- [Batch 10](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH10.md)
- [Batch 11](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH11.md)
- [Batch 12](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH12.md)
- [Batch 13](../../tests/r5-revocation-candidate/FULL_PROJECT_OFFLINE_BATCH13.md)

Historical and supplementary evidence:
- [Seven-batch archive](R5_SECURITY_CANDIDATE_ACCEPTANCE_ARCHIVE.md).
- [Partial physical W5 evidence](R5_W5_STAGING_PARTIAL_ACCEPTANCE_2026-12-17.md).
- [Physical-device checklist](V4_OFFCHAIN_R5_PHYSICAL_WALLET_ACCEPTANCE.md), 12 not_run.
- [Supplementary batch-13 evidence and residual scope](../../tests/r5-revocation-candidate/BATCH13_ACCEPTED_CI_AND_RESIDUAL_SCOPE.md).
- [All supplementary candidate source, test and review files at frozen SHA](https://github.com/jill0010/ton-marketplace/tree/757c428ca3681da2249b9cabbcc2e6476b25e653/tests/r5-revocation-candidate).
- [Accepted latest focused workflow](https://github.com/jill0010/ton-marketplace/actions/runs/50276974884): proof 155073270350, revocation-lab 155073270812, success.
- [Accepted latest full workflow](https://github.com/jill0010/ton-marketplace/actions/runs/50276974912): database-rls 155073270563, dependency-and-release 155073270951, edge-safety 155073270990, frontend 155073271015, contracts 155073271033, success.

Latest verified regression counts: 37 static checks; 53 observed PostgreSQL lock waits; 14 assembled HTTP/SQL Deno tests; 7 historical race scripts; 7 administrator OIDC scenarios including 5 actual lock waits; 50 workspace SQL installs and 35 historical regression files; 150 denied role invocations and 64 effective workspace RPC ACLs; 35 historical channel SQL steps including 12 regressions; 13 atomic installation modules; 21 P2/P3 source steps including 11 regressions; 10 data foundation SQL steps; 4 synthetic proof-shape adaptations; 17 existing definer functions assigned to 7 restricted owners; 13 existing candidate definer ACLs; 3 profile RPCs; 3+4+5 scoped business RPCs; P3.4 evidence table structure/RLS/OID/constraint/row summary comparisons and independent database cleanup; 38 proof tests; 38+1 Edge tests; 143 frontend Deno tests; two Node four-test sets (one real Auth SDK set); 16 browser assertions with sandbox retained and loopback-only network isolation; 198+1 contract emulator tests; 45 unchanged historical migrations; npm audit zero, OSV 66 exact npm versions zero findings; 347 historical lint warnings, zero errors, JSR advisory coverage not verified.

The 53 lock waits are suite-wide, not proof of dedicated races on every newly migrated business interface. No actual physical device, payment authorization, asset ownership, production environment or external service is accepted by these counts.

## 3. R6 handoff register

The prior integrated SQL inventory identified 27 direct legacy service invoker dependencies. At the accepted baseline, 5 old OAuth entrypoints have been closed in the candidate and 10 direct business dependencies have passed candidate integration tests. Two additional indirect interfaces (issue_intent_code and save_linked) passed candidate regression. 12 of the original direct dependency signatures remain for R6 reconciliation, migration and positive acceptance. This is an original-inventory accounting, not a guarantee of a complete current dependency graph.

| R6 work group | Outstanding original direct signatures (public schema) |
|---|---|
| Reservation and recipient | v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid); v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid); v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid) |
| Delivery | v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid) |
| Test-wallet lifecycle | v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text); v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint); v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text) |
| Eligibility and attempt recording | v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text); v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text) |
| Native import | v4_offchain_native_import_allowed(text) |
| Auction alerts | v4_auction_alert_preference(text,uuid,uuid,boolean); v4_auction_queue_customer_alerts() |

Re-inventory effective function definitions/ACLs after all candidate overlays. In particular, challenge consumption has an earlier restricted-owner candidate, so reconcile its actual status rather than duplicating work or counting it twice. Trace indirect calls, Edge handlers, workers, triggers and frontend authorization boundaries; do not assume the 27 count is exhaustive. Keep outstanding business pathways blocked from production; do not satisfy positive acceptance merely by disabling them. Preserve separate identity, asset ownership, payment and transfer authorization. Synthetic proof never establishes real asset ownership.

## 4. Bounded R6–R9 roadmap

The approved [six-asset shared security architecture](FREEGMENT_SHARED_SECURITY_ARCHITECTURE.md) is unchanged, including asset-specific adapters for collectible usernames, +888 numbers, gifts, channels, groups and bots. This is the R1–R9 security route, distinct from the repository's permanent S01–S10 master roadmap; neither numbering scheme is changed.

| Stage | Fixed deliverable |
|---|---|
| R5 | Offline wallet identity, session continuity, revocation and device readiness checkpoint; physical evidence remains pending as a separate release prerequisite |
| R6.1 | Inventory baseline differences and six asset paths; enumerate shared primitives, direct/indirect callers, duplicate implementations, risks and migration order |
| R6.2 | Integrate common identity/session, wallet, administrator and object-authorization contracts into actual business callers; reconcile 12 outstanding original signatures and all discovered indirect paths |
| R6.3 | Cross-asset/action/object isolation and full integrated offline acceptance; positive/negative business tests, least privilege, concurrency, evidence preservation and unchanged release gates |
| R7 | Username and +888 asset-specific offline acceptance, collection/item/ownership, mock settlement and error recovery |
| R8 | Gift-specific offline acceptance, distinguish on-chain and Telegram-native states |
| R9 | Six-category integrated offline review, independent gates, evidence and separate release decisions |

R6.1 is inventory-only; observed main reference `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`, accepted security reference `757c428ca3681da2249b9cabbcc2e6476b25e653`. Compare read-only; do not merge main or replace the safety baseline. R6.1 completes when all six asset paths and common modules, authorization entrypoints and duplicate implementations are inventoried with source references, the 27 original signatures are reconciled, indirect coverage and gaps documented, and a prioritized risk matrix and integration sequence recorded. No new implementation work is a condition of R6.1 itself.

R6.2/6.3 require actual positive and negative offline business evidence, exact actor/session/identity revision, asset/action/order binding, permission matrix, atomic rollback and retained regressions. Any uncompleted item stays explicitly open. New work must be assigned to its owning stage with a bounded acceptance criterion, not automatically extend the prior stage. Do not proceed to production based on any offline stage completion.

## 5. Unchanged safety and release gates

All eight statuses in [release blockers](V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json) remain not_verified. Twelve physical-device cases remain not_run. Preserve V4 listing hard block, disabled real payment/trade, independent proof/signer/observer/immutable archive/production permission and final security review requirements. The accepted candidate is not deployed. No main merge, deployment, production DB write, real recovery email, real password change, payment signing, payment, ownership transfer or new transaction. Synthetic-only isolated tests, browser sandbox and network isolation retained; no weaker tests or safety controls. The administrative closeout neither releases funds nor certifies real asset ownership.
