# S08-05 / F05 — Focused MarketplaceReserveV3 and NFTEscrowV2 Security Review

**Date:** 2026-12-01. **Review scope:** source at `fbb8c9eb656379d1474a54aff8cc4ba1c6ed96a7` on `feature/reserve-refund-v3-audit`. **Disposition:** **OPEN / NO-GO**; this is a focused internal source review, not a third-party audit or a security certification.

## Reviewed existing custody and payment protections

- `MarketplaceReserveV3.tolk:78-90, 204-238`: binding of coordinator, Escrow and treasury is owner-authorized and one-time, with preliminary configuration restrictions.
- `MarketplaceReserveV3.tolk:240-425`: buyer funds are checked against exact product price plus 0.2 TON; order, payout and reserve liability records are persisted before the asynchronous allocation request; repeat purchase/query IDs are rejected.
- `MarketplaceReserveV3.tolk:162-202, 513-618`: release is reserved for authenticated coordinator confirmation and Escrow delivery callbacks, with matching order/escrow/NFT/buyer/query records; payout messages follow state changes and reserve refund is dispatched to the recorded vault.
- `MarketplaceReserveV3.tolk:621-714, 1050-1297`: seller/platform retry is gated by bounced payout status and original destination/query; buyer-refund permissionless retry is prohibited; RichBounce messages are correlated to state before mutations.
- `NFTEscrowV2.tolk:32-89`: collection status and item-code configuration are owner-authorized, with two fixed compatible code hashes.
- `NFTEscrowV2.tolk:91-236`: custody registration is initiated by the bound Marketplace; the exact collection, item index, item code and NFT StateInit-derived address must match. NFT deposit callback requires NFT sender, previous seller and the listing payload marker/query ID.
- `NFTEscrowV2.tolk:282-418, 421-509`: release/refund requires the Marketplace sender and the right escrow status; NFT transfer sends are accompanied by query-indexed pending state; NFT-originated excesses are matched to pending callbacks.
- `NFTEscrowV2.tolk:513-645, 653-790`: callback acknowledgments verify the bound Marketplace identity and all identity fields; owner-gated retries preserve callback records; RichBounce processing checks sender, query, asset and expected recipient before restoring custody state.

**These are positive source observations, not sufficient evidence to approve Mainnet.**

## Focused unresolved findings

### F05-01 — HIGH: NFT ownership transfer success cannot be inferred from `NftExcesses` alone

`NFTEscrowV2.tolk:421-509` marks a custody record `Released` or `Refunded`, removes the asset index and notifies Marketplace when it receives `NftExcesses` (`0xd53276db`) from the corresponding NFT Item and correlated query ID. The code does **not** check the live NFT owner after a presumed successful transfer. For standard NFT contracts `excesses` often indicates processing of the transfer, but provenance and finality depend on the particular allowlisted NFT implementation and its behavior.

**Action:** document and test the exact official allowlisted NFT transfer/excesses semantics, including bounced transfer, wrong-owner, duplicate excesses, and late callbacks. Where proof of new owner cannot be derived safely from the Item's verified code and messages, keep the transfer in an unresolved/reconciliation state instead of treating a callback as independent custody finality. Do not add a broad new architecture.

### F05-02 — HIGH: seller/platform payout status 2 is an attempted outgoing transfer, not independently confirmed receipt

`MarketplaceReserveV3.tolk:513-618` changes seller/platform payout statuses to 2 and overall order to 5 **before sending** actual TON payment messages. `onBouncedMessage` converts a correlated bounce into status 3 and permits gated retry. This is valid asynchronous accounting for *dispatch*, but a successful Action/transaction must not be described as independently proven beneficiary receipt solely based on those on-chain status fields.

**Action:** preserve the existing payout state machine; require the independently verified historical receipt approach from F03-03, or an equivalent trust-anchored receipt check, before the off-chain settlement operator labels a payout as final. Test unconfirmed, bounce and retry scenarios. The prior F03 proof covers only one historical order; it does not automatically validate all future orders.

### F05-03 — HIGH: incoming cross-contract funding and refund paths require full failure-path confirmation

`MarketplaceReserveV3.tolk:92-160` changes refund to `settlement.gross + processingReserve` when the coordinator returns the exact 0.2 TON failed allocation. `EscrowRefundedV2` later sends buyer principal and may invoke Vault; F01/F02 simulated some of these cases. The review cannot establish all adversarial timing cases around the asynchronous `AllocateReserveV3`, `ReserveAllocationFailedV3`, `EscrowRefundedV2`, `DispatchReserveRefundV3`, and bounced external transfer paths from source alone.

**Action:** reuse existing focused emulator tests and check cases for coordinator returning funds, missing Vault, late failure callback, delayed seller return, and buyer payout bounce. Explicitly assert at-most-once principal accounting and no release of NFT before vault acknowledgment. Avoid new funded testnet purchases.

### F05-04 — MEDIUM: configuration and operational custody constraints require release-time evidence

The Mainnet deploy script sets three distinct validator keys and quorum 3/3; this proves neither separation of real signer operators (F03-01) nor correct public-key provenance. Collection item code allowlisting and cross-contract identities need final approved StateInit and read-only post-deployment binding verification. Escrow's owner-authorized callback retry can impact operational liveness.

**Action:** document approved release parameters and responsible operators separately from private seed storage. Keep F04 final StateInit and F03-01 separate gates.

## Outcome and release gate

- **F05 remains OPEN.** No verified exploit is claimed from inspection alone; F05-01 through F05-03 represent concrete security/finality assurance gaps requiring targeted evidence or fixes, not a license to deploy.
- Prior F01/F02 contract regressions and F03 historical transfer proof remain valid; do not replay completed historical transactions.
- A full independent security audit has not been performed. Production security sign-off and any explicit release-risk acceptance must be separate from this source analysis.
- **S09/Mainnet remains NO-GO.** No wallet signing, contract deployment or on-chain financial operations were performed.

## Focused existing emulator regression result (2026-12-01)

- Workflow creation [8416499](https://github.com/jill0010/ton-marketplace/commit/841649992f5902545c9e81fc3a37751adb42c3e6), first run [#46563460382](https://github.com/jill0010/ton-marketplace/actions/runs/46563460382) **failed due to a CI log-classifier false positive**: it grepped `failure` in test names, although the actual log stated `159 passed in 26 files`. No failing contract test was reported.
- Classifier fix [abfb41d](https://github.com/jill0010/ton-marketplace/commit/abfb41da64868f645b8d45d53d8f270b3335257c) now checks Acton's explicit passing summary and failure-marked test cases, instead of treating expected failure-case names as failures.
- **Final successful regression:** [GitHub Actions #46563583385](https://github.com/jill0010/ton-marketplace/actions/runs/46563583385), evidence [artifact 15447436107](https://github.com/jill0010/ton-marketplace/actions/runs/46563583385/artifacts/15447436107). Official Acton `acton build` passed, seven source-level authorization/state-machine invariants passed, and **159/159 emulator tests passed across 26 files**.
- **Scope boundary:** repeat execution of existing tests demonstrates no observed regression in those already-covered scenarios, not exhaustive proof of future recipient fund receipt, official NFT owner after transfer, or all adversarial asynchronous timings. F05-01 to F05-03 remain as release-time assurance gaps; no additional on-chain tests or deploys were performed.

## F05-02 evidence semantics hardening and targeted validation (2026-12-01)

- [Commit e6b6c9d](https://github.com/jill0010/ton-marketplace/commit/e6b6c9d51754d61ee3f39d7f4c71d653da48ed39) makes `verify-v3-transfer-finality.mjs` mark matching testnet RPC outbound/inbound records as `evidenceLevel=RPC_CROSS_ACCOUNT_CORROBORATION_ONLY`, `cryptographicFinality=false`, and `payoutFinal=false`. It retains existing `verified` for backward-compatible RPC evidence checks; consumers must use `payoutFinal` for paid-final assertions. Matching RPC account records are **not** a cryptographic Masterchain proof.
- [Commit 0333da2](https://github.com/jill0010/ton-marketplace/commit/0333da25bf2b486acd2c4b879a07cd1eb1eaa0e2) adds a regression asserting RPC-only evidence cannot be labeled cryptographic finality or final paid receipt.
- First expanded job [#46564199210](https://github.com/jill0010/ton-marketplace/actions/runs/46564199210) failed because the separate Node test step did not install the repository's locked `@ton/core` dependency; the existing Acton emulator suite still passed **159/159**.
- [Commit 17a2d88](https://github.com/jill0010/ton-marketplace/commit/17a2d8857943429048b2463e435e01be78f3e34b) fixes CI by running `npm ci --ignore-scripts` at repository root before the targeted Node tests.
- **Successful verification:** [Actions #46564345340](https://github.com/jill0010/ton-marketplace/actions/runs/46564345340), evidence [artifact 15447142835](https://github.com/jill0010/ton-marketplace/actions/runs/46564345340/artifacts/15447142835): full **159 Acton tests passed in 26 files**, and **7/7 focused Node tests passed** (zero failures), including the new paid-finality separation test. No wallet, deploy or funded transaction was used.
- **Residual F05-02:** positive payout receipt for future orders still requires authenticated inclusion evidence; setting `payoutFinal=false` avoids falsely claiming it but does not implement a full production-finality attestor. F05-01 and F05-03 likewise remain OPEN. S09 is NO-GO.

## Focused reuse of already-passing NFT owner and reserve-failure tests (2026-12-01)

F05-01 **existing emulator coverage is stronger than a callback-only assertion**, but remains implementation-specific:
- `tests/nftescrow-v2-release.integration.test.tolk` tests real emulator NFT owner getter: successful buyer delivery requires `nftItem.owner() == buyer.address` and Escrow status `3`; successful seller refund requires `refundNftItem.owner() == seller.address` and Escrow status `5`. Rejected seller return instead verifies NFT remains owned by Escrow, custody record returns to status `1`, and asset index remains intact. Forged refund request and unauthorized callback retries are rejected. These assertions are included in the **159/159 passing tests** from [Actions #46564345340](https://github.com/jill0010/ton-marketplace/actions/runs/46564345340).
- `tests/marketplace-v2-official-item-transfer.integration.test.tolk` separately exercises a deployed allowlisted NFT Item in emulation, but it tests the legacy MarketplaceV2 pathway, **not** a fresh MarketplaceReserveV3 production end-to-end buyer purchase.
- `tests/reserve-coordinator-v3.test.tolk` covers allocation success, duplicate rejection, wrong funding amount, and failed vault funding returning only the reserve principal. The latter asserts `binding.status == 3` and `returnedNano > 200000000`. It does not by itself prove that a later buyer refund cannot race with an NFT delivery callback.
- `tests/marketplace-v2-failure-compensation.integration.test.tolk` validates buyer compensation only after NFT return, but it is the **V2 fixture**, not a V3-specific coordinator/marketplace/refund integration test.

**F05-01 status: emulator owner-change and bounce behavior evidenced; release caveat OPEN for independently authenticated official mainnet NFT ownership after a new transfer. F05-03 status: existing constituent failure checks PASS; a V3-specific end-to-end asynchronous compensation race proof remains OPEN.** Avoid duplicate tests of existing V2 scenarios; only V3-specific missing paths are candidates for further test changes. No contracts were changed by this evidence update and no network transactions were sent.

## F05-03 — New V3 reserve allocation failure and delayed NFT-return regression (PASS for specified scenario, 2026-12-01)

- Candidate test revision: [f3fd48e](https://github.com/jill0010/ton-marketplace/commit/f3fd48ec4397b7db1cfbc40f36e1e840ed82050a), `contracts/marketplace/tests/s08-f05-v3-reserve-refund-race.integration.test.tolk`.
- [Contracts #46566568092](https://github.com/jill0010/ton-marketplace/actions/runs/46566568092): **completed / success**. The official Acton test log explicitly reports `F05 V3 failed vault allocation never releases NFT and requires seller return before refund` passing, with **160 passed in 27 files**.
- Confirmed scoped checks from the test: failed dedicated Vault allocation produces an authenticated coordinator failure; resulting reserve binding status is `3`, order delivery enters refund-awaiting-seller-return, the recorded buyer-refund payout is initially pending, no NFT-release transaction is permitted, and an unexpected late allocation confirmation is rejected. After a matched `EscrowRefundedV2` callback the buyer-refund payout transitions to dispatched; an exact duplicate callback cannot create another payout. This is an **emulator** scenario, not a successful paid-on-chain transaction or an independently verified buyer credit.
- The original F05-03 unbounded race concern is narrowed to remaining asynchronous cases **not** proven by this regression (e.g. authentic delayed bounce after seller-return, underfunded callback action phase, and settlement/ReserveVault refund reconciliation across adversarial message reorderings). Do not reopen passed S04/F01/F02 evidence.
- **Disposition:** F05-03 *specified scenario* PASS; general F05-03 assurance gate remains OPEN until untested high-risk paths are resolved or explicitly bounded by release policy. F05-01 independent official NFT ownership and F03-01 operational signer independence also remain outstanding. **S09 NO-GO.**

## F05-03 follow-up: authentic late confirmation and duplicate outbound refund (2026-12-01)

- [e7de8f0](https://github.com/jill0010/ton-marketplace/commit/e7de8f0aed4e15c95e90d707512ad4bb2343f45c) corrects the late coordinator-confirmation adversarial case to use `reserve.paymentHash` instead of an unrelated magic hash. The test expects exact rejected exit code `743` after the order's failed reserve state was committed.
- [36c0ca6](https://github.com/jill0010/ton-marketplace/commit/36c0ca605d195dbe40a5c6b946b0e059a11035e1) adds direct transaction-trace inspection after an exact duplicate `EscrowRefundedV2`: it asserts no second Marketplace-to-buyer child transfer occurred, in addition to confirming the refund payout remains in state 2.
- Latest [Contracts #46568419851](https://github.com/jill0010/ton-marketplace/actions/runs/46568419851) completed **success** and the Acton log confirms **160 passed in 27 files** including the enhanced F05 refund-race integration test. [V3 Candidate Build Check #46568419896](https://github.com/jill0010/ton-marketplace/actions/runs/46568419896) also completed **success**.
- **Caveat:** the full Contracts job reports baseline formatting diagnostics (`Error: Files are not formatted`) in its separate non-blocking formatting step. Therefore CI success proves compiler and test gates passed; it does not mean lint/formatting are entirely clean. No mainnet deployment/signing or additional funded transaction occurred.
- **F05-03 targeted negative paths PASS:** authentic late allocation callback rejected after funding failure; buyer refund waits for NFT seller return; duplicate seller-return message cannot dispatch a second buyer payment. Remaining risks are separate cryptographic NFT-delivery finality, external TON recipient receipt authentication, and untested asynchronous recovery paths. **F05 remains OPEN; S09 remains NO-GO.**

## F05-03 remaining blocker: direct coordinator allocation bounce

MarketplaceReserveV3 sends AllocateReserveV3 with RichBounce and 0.28 TON, after persisting pending reserve and order liabilities. Its bounce handler has no allocation opcode 0x72730601 branch and rejects non-Escrow senders after payout handling. A direct coordinator rejection can therefore strand a pending order. This is a source-level recovery gap, not yet an emulator reproduction. Existing ReserveAllocationFailedV3 requires exactly 0.2 TON and a non-null vault; a direct bounce cannot safely be treated as that callback. Coordinator vault-funding bounce also records failure before checking whether returned value covers 0.2 TON. Required remediation: correlate authenticated rich bounce with original amount, buyer, order and payment hash; distinguish direct allocation failure from funded vault failure; verify principal coverage before refund authorization; preserve seller-return prerequisite and replay protection. Add focused emulator reproduction before production changes. No mainnet transactions or deployments. S09 NO-GO.

## F05-03 direct Coordinator bounce — reproducible recovery and regression verified (2026-12-01)

The preceding "remaining blocker" was a pre-fix finding and is **superseded for the adequately funded direct-bounce path** by the following concrete evidence.

- [6385263](https://github.com/jill0010/ton-marketplace/commit/6385263ddcfdb2d353b6edf707475ba3ebfb747a): new emulator regression reproduces the original bug, with Coordinator rejecting a conflicting order allocation (exit 783) and an authenticated rich bounce returning to Marketplace while its reserve and order remain pending. [Contracts #46569645878](https://github.com/jill0010/ton-marketplace/actions/runs/46569645878) passed **161 tests / 27 files**, including the positive reproduction.
- [6def2ff](https://github.com/jill0010/ton-marketplace/commit/6def2ff26d2efb2a549f5c741b32e28370238e75) and syntax correction [0679ef0](https://github.com/jill0010/ton-marketplace/commit/0679ef0367814972b55a1376d90de027bc881f67): Marketplace onBouncedMessage now correlates the original 0.28 TON AllocateReserveV3 rich bounce with the configured Coordinator, original value, order, buyer, payment hash, pending states, pending refund operation, and principal return of at least 0.2 TON. It transitions the binding to status 4 (failed **without** a Vault) and requests NFT seller return. The existing authenticated EscrowRefundedV2 callback alone then allows the one-time buyer refund and recognizes this no-Vault status; replay remains idempotent. No NFT buyer-release callback is sent.
- [0bc6aab](https://github.com/jill0010/ton-marketplace/commit/0bc6aab588eb1c21d4736f1b158d74eff32964d0): updated test asserts direct-bounce recovery status, no early transfer to buyer, refund after exact seller-return callback, and no second transfer on duplicate callback.
- Final revision [0679ef0](https://github.com/jill0010/ton-marketplace/commit/0679ef0367814972b55a1376d90de027bc881f67) confirmed by [F05 focused #46570328531](https://github.com/jill0010/ton-marketplace/actions/runs/46570328531), [Contracts #46570328374](https://github.com/jill0010/ton-marketplace/actions/runs/46570328374), and [V3 Candidate Build Check #46570328542](https://github.com/jill0010/ton-marketplace/actions/runs/46570328542), all **success**. Two independent Acton test workflows each reported **161 passed in 27 files**.
- The Contracts workflow's formatter step reports non-blocking repository formatting diagnostics. This does **not** invalidate compiler/test success but formatting cleanliness is not established.
- Residual safety gate: a direct rich bounce returning **less than 0.2 TON** deliberately leaves liabilities pending for reconciliation; no automatic gross+reserve refund is authorized. Formal funded-backstop/manual-resolution and separate official NFT finality assurance are **not** proved. This scoped branch change also changes production bytecode and therefore **supersedes any previously frozen F04 code hash**; final compiler/StateInit provenance must be regenerated on the eventual frozen release candidate. No mainnet transaction or contract deployment performed.
- **Disposition:** F05-03 *funded direct Coordinator bounce emulator recovery* PASS; F05 remains OPEN and **S09 NO-GO**.
