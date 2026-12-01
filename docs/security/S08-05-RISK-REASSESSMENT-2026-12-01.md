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
