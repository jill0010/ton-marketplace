# S08-F03-03 — Isolated 3/3 Testnet deployment handoff (NO-GO)

Source branch: `feature/reserve-refund-v3-audit`. This is a **non-executable release handoff**, not a deployment authorization.

## Evidence already accepted

- Offline StateInit / canonical TON address calculation, four distinct candidate addresses, 3/3 quorum, network global ID -3, epoch 1, and Coordinator Vault code hash: `.github/workflows/s08-f03-testnet-stateinit-offline.yml`, successful Actions run #46680188411.
- Candidate Marketplace, Escrow, Verifier and Coordinator immutable references: offline F03-02 validation. Owner-set Marketplace Escrow, Treasury and Coordinator flags remain **false** in candidate StateInit.
- Isolated Verifier emulator: two valid signatures rejected, three valid signatures accepted; callback replay rejected after acknowledgement. This establishes simulation behavior only.

## Explicit exclusion

`contracts/marketplace/scripts/deploy-v3-production-testnet.tolk` is an **old S07 historical deployer**. Its verifier threshold is **2**, its candidate nonce behavior differs from F03-01, and its resume options can reference historical addresses. **Do not edit it into the new deployer, and do not invoke it.**

`.github/workflows/deploy-marketplace-v3-production-testnet.yml` is a permanently disabled historical funded purchase flow. **Never re-enable or reuse** it. The old settled order and 2/3 Verifier are immutable historical evidence, not part of the new 3/3 candidate.

## Requirements for a future separate, explicitly approved Testnet-only deployer

1. Pin exact commit SHA and exact offline evidence manifest, including all four candidate addresses and canonical hashes, Vault code hash, treasury, owner, nonce `20261201`, and each of the three *public* signing keys. Reject any mismatch. A code or init change requires a **new** offline identity manifest and review.
2. Require a *separate explicit Testnet deployment authorization*, original execution attempt only, and an atomic preflight confirming none of the four candidate accounts is already active or deployed. No funded purchase, fixture NFT mint, order creation or settlement signature may be bundled into the deployment step.
3. Use fresh candidate StateInit with Verifier `threshold=3`, `networkGlobalId=-3`, `epoch=1`; Escrow → Marketplace, Verifier → Marketplace, Coordinator → Marketplace + new Verifier, and Coordinator → intended ReserveVaultV3 bytecode. Do not reuse historical Verifier, Marketplace, Escrow, Coordinator or Vault instances.
4. Verify wallet ownership **without exporting mnemonic or seeds to GitHub logs**, check balance separately, and lock the execution to TON **testnet** only. Independent signer private keys must not be present in the deployment runner or a single shared GitHub Secrets store.
5. After deployment, require authenticated read-only code-hash, initial data and getter verification of all four deployed accounts. Verify three distinct Verifier public keys, threshold 3, epoch 1 and network -3. Verify Coordinator's pinned Verifier and Vault code hash and Escrow's pinned Marketplace.
6. Only after these checks may a separately approved, single-attempt owner configuration set Marketplace → Escrow, Marketplace → Treasury and Marketplace → Coordinator. Re-read each getter and configuration flag. Never claim a bidirectional binding before those transactions are observed.
7. Any failed, ambiguous or partially submitted transaction halts the workflow; **do not rerun a deployment or send a second payment automatically**. Recover through read-only state inspection and an explicit case-specific authorization.
8. Preserve the historical S07-09 finality evidence and keep F03 independent signer custody and review, F04 exact final bytecode provenance, and F05 focused security review open. **S09/Mainnet remains NO-GO.**

## Current decision

**READY FOR SEPARATE 3/3 TESTNET DEPLOYER IMPLEMENTATION, NOT READY FOR ON-CHAIN DEPLOYMENT.** No chain transaction, private signing, Mainnet use or operational signer release is authorized by this document.
