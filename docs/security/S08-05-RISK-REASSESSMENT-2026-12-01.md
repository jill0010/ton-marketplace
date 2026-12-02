# S08-05 — Candidate risk reassessment, 2026-12-01

**Decision: NO-GO for S09/Mainnet.** This reassessment covers the isolated `feature/reserve-refund-v3-audit` candidate at `d1302c6777bdb4e74ac0d24222b148974c65b25f`, not the `main` branch. No deployment, wallet signing, funded transaction, or release approval occurred.

## F01 and F02 disposition (candidate-only)

- **F01 — resolved at source and simulation level:** immutable network binding between ReserveVault/Coordinator/Verifier accepts Testnet -3 and Mainnet -239 in their respective configurations and rejects cross-network proof. Mainnet-domain tests use an emulator only; they are not Mainnet transaction evidence.
- **F02 — resolved at source and simulation level:** a pending verifier statement can be revalidated and have its callback redelivered. Existing signature quorum, network, expiry, domain and vault identity rules are rechecked; a verifier acknowledgement (consumed state 2) bars another verifier callback. The Vault enforces its own active statement hash, sender, order, operation and query identity, and post-settlement replay rejection. Proof expiry still requires a freshly signed statement; unattended recovery and availability guarantees have not been demonstrated.
- Candidate SHA `d1302c6777bdb4e74ac0d24222b148974c65b25f`: [Contracts #46546375636](https://github.com/jill0010/ton-marketplace/actions/runs/46546375636) and [V3 Candidate Build Check #46546375715](https://github.com/jill0010/ton-marketplace/actions/runs/46546375715) succeeded with **159/159 contract tests**. The new `production reserve recovers bounced verifier callback without duplicate refund` test constructs a callback rejection and restores processing through the normal proof submission path, checking 0.2 TON in-flight preservation, zero premature paid balance, exactly one 0.2 TON paid accounting update and unchanged operation/query identifiers.
- Scope of F02 closure is **local emulation and code regression**, not a live network callback outage guarantee. In particular, account balances/getters are not independent receipt finality.

## Remaining release risks

### F03 — PARTIAL CLOSURE: historical transfer finality PASS; independent signing BLOCKER
- Testnet attestor `contracts/marketplace/scripts/attest-v3-testnet-reserve-refund.mjs` loads all three validator seeds and creates three signatures within one process. Distinct public keys and 3/3 signatures are not proof that signing authorities are operationally independent.
- **F03-02 and F03-03 historical finality PASSED:** independent Lite Client verification chained the trusted testnet checkpoint to Masterchain 98361604, then backward to historical Masterchain 98360221, authenticated the exact historical shard 103540951 via shard-state Merkle proof, and confirmed the four archived transactions by Merkle inclusion and exact BOC hashes/LTs. Final successful workflow [#46560844004](https://github.com/jill0010/ton-marketplace/actions/runs/46560844004). This closes the historical order's chain-finality evidence only. See `docs/security/S08-05-F03-EVIDENCE-2026-12-01.md`.
- **F03-01 remains BLOCKER:** independent signer/key custody, quorum governance, compromised-signer response, and independent validation/reconciliation rules require evidence of actual operational separation. Historic locally generated signatures and a single coordinator are insufficient; do not substitute testnet proof for distinct signer operation.

### F04 — BLOCKER: production candidate provenance
- Historical S08-03 Vault/verifier code hashes pertain to earlier source/deployment. The F01/F02 edits alter candidate code; previous hash equality cannot certify new binaries.
- Pin exact source SHA, Acton/Tolk/compiler versions, deterministic build inputs, five contract code hashes, network global IDs, initialization parameters and read-only on-chain hashes where applicable. No new deployment is authorized by this assessment.

### F05 — BLOCKER: remaining focused audit and release ownership
- Complete targeted security review of MarketplaceReserveV3 and NFTEscrowV2 callback, authorization, custody and payouts. This is not an independent audit or formal security certification.
- With no third-party audit, document known unaudited risks and obtain explicit informed owner acceptance **only after** all blockers are resolved. Explicit separate authorization is required for any future S09 signing, Mainnet deployment, or real-funds transaction.

## Release gate
**NO-GO** until F03, F04 and F05 are resolved with evidence on the final pinned source. Keep PR #5 as draft; do not merge its broad historical diff directly into `main`. Preserve S01–S10 framework; no repeated purchases, unnecessary testnet redeployments or Mainnet transactions.


## 2026-12-01 follow-up: F05 deficient direct-bounce funded backstop regression

- **Reviewed candidate:** `52d0f57f5ca63f1b4887361cf2ee7fb68ec6656c` on `feature/reserve-refund-v3-audit`. Verified successful [Contracts #46578243723](https://github.com/jill0010/ton-marketplace/actions/runs/46578243723) and [V3 Candidate Build Check #46578243716](https://github.com/jill0010/ton-marketplace/actions/runs/46578243716). Both checks compile and execute the emulated contract suite. This supersedes earlier local-regression counts and candidate SHA references for F05's tested behavior; it does not supersede the dated historical F03 chain evidence.
- **F05-03 targeted closure (emulator):** test `F05 V3 deficient rich bounce owner funding and custody gated refund` passes. It enters binding `status=5` through an explicitly modeled underfunded RichBounce from the configured coordinator, rejects unauthorized/underfunded/wrong-hash recovery, accepts owner-funded 0.28 TON recovery, requires the NFT seller-return callback before dispatching the 4.2 TON buyer refund, and rejects duplicate recovery and duplicate refund dispatch. The earlier already-funded direct-bounce and Vault-failure regressions remain passing. **This simulated bounce is injected evidence, not an authentic low-principal bounce observed on Testnet/Mainnet.**
- **F05 scoped test disposition:** the known direct-coordinator-bounce and compensating refund *contract-state-machine* defect paths are covered by passing targeted emulator tests. Do not reopen them or replay funded purchases without a new concrete defect. Other security assurance boundaries are not discharged: F05-01 independently authenticated ownership/official NFT transfer finality, F05-02 independently authenticated final recipient credits for future orders, and any untested message/action failure ordering. The owner compensation is a *manual operational dependency*, not an automatic insolvency guarantee.
- **F04 reset condition:** changes to `MarketplaceReserveV3.tolk` after the earlier five-code-hash manifest mean historical F04 candidate hashes cannot certify this exact revised candidate. Before any S09 release, pin the final source and rerun the offline provenance manifest with approved StateInit and addresses; no Mainnet deployment exists to verify here.
- **F03-01 still BLOCKER:** real 3/3 independent signer operation and custody have not been evidenced by distinct keys or emulator tests alone.
- **S08-05 decision remains NO-GO for S09/Mainnet**, despite F05's targeted regression passing. A separate owner risk acceptance cannot waive missing custody/finality evidence silently. No signing, mainnet transaction, or deployment was performed for this follow-up.

## 2026-12-02 — S01–S10 mainline return / S08-05 focused blocker triage

**Active contract baseline:** independent 3/3 attestation remains mandatory in the existing reserve settlement path. The autonomous/no-external-signer design note was explicitly superseded on 2026-12-01. A future customer-unattended design is a separate engineering decision and cannot be assumed implemented or silently enabled. **S09 remains NO-GO; testnet-only evidence, no Mainnet execution.**

### Reused evidence; do not rerun

- The isolated Order 1 refund dispatch and buyer receipt, precise full-message Cell/body/amount/LT, authenticated historical shard, pinned Masterchain ancestry and exact Masterchain shard descriptor have been established in successful read-only workflows, including [#46820987568](https://github.com/jill0010/ton-marketplace/actions/runs/46820987568). Preserve these outcomes and their scope.
- The historic ActionPhase reports exactly one action, one message and result code 0, committing to action-list hash `793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683`. An offline native message-action hypothesis produced `715fc21bc9d57c9a06e9f19bc1ae72cc79ce9a8e2af2deb755792ea3faba5993`; 0–255 candidate modes and five finalized-message/pre-action candidates did not match. This is **not** an authenticated historical TVM c5 preimage. No signing approval follows from it.

### S08 remaining release blockers — priorities

1. **F03-01 (OPEN):** independent 3/3 operator custody, separately reviewed immutable settlement evidence, independent detached signatures and accountable approval. The historical Vault's stored pre-send message template hash differs from the finalized outbound message hash. Distinguish the two in the settlement statement / contract verifier; resolve the actual compatibility and evidence gate before any 3/3 approval. Do not endlessly enumerate alternate message layouts. If historical c5 replay is genuinely required by the signed-statement specification, scope it as one explicit dependency with a deterministic acceptance test, not a new subprogram.
2. **F04 (CANDIDATE-ONLY):** after final production-contract code and initial-storage/configuration freeze, pin compiler inputs, five production code hashes, StateInit identities, source commit and deployment policy; historical builds do not certify a changed candidate. Avoid repeated hash-freezes before contract changes end.
3. **F05 (FOCUSED):** preserve passing NFT buyer-ownership and historical payout/credit evidence, existing callback/bounce/compensation emulator coverage; resolve only remaining concrete high-risk code defects or operational finality requirements for future orders. A successful dispatch or getter alone is not recipient finality. Record residual unaudited risks for explicit review.
4. **Operational release gate:** verify frontend/order-indexer/status labels, monitored failure handling, emergency pause/recovery, signer rotation/outage response, and a fresh explicit release decision. None of this authorizes Mainnet transactions.

### Work limit and decision

Stop repetitive Hash/serialization scans, duplicate archival work, historical purchase replays, and unnecessary Testnet redeployment. Continue with a **bounded S08 F03/F04/F05 evidence-and-release review** of the current production contract interfaces; write code only for a demonstrated blocker. Do not close F03 or S08 by reclassifying missing proof as passed. Preserve original S01–S10 numbering and the V3 contracts. S09/Mainnet = **NO-GO** until the actual required gates are satisfied and the owner separately authorizes any applicable Mainnet action.
