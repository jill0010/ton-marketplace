# S08-05 / F03 — Current Vault cryptographic proof gate (2026-12-03)

**Decision: OPEN / NO SIGNING / NO BROADCAST / TESTNET ONLY.**

## Previously accepted evidence — do not repeat
- Isolated TON testnet 3/3 verifier reads and historic transfer inclusion/finality remain scoped to their exact transactions and contracts.
- GitHub Actions #46959988570 passed; the current testnet-only signer/relay tests verify keys, detached 3/3 signatures, settlement body, identity and historical transaction Account HASH_UPDATE.
- Historic Account BOC equality to Transaction.state_update.new_hash proves **that transaction's post-state**, not that the same Account is present in the current shard state.
- Local Lite Client `getaccount` transcript parsing checks requested account and referenced masterchain/shard identities. It does **not** supply a locally checked account Merkle path/root or exclude later transactions; do not treat its claimed success as a stand-alone cryptographic current-state certificate.

## True release blocker
A locally verifiable account **shard-state Merkle membership proof** for the exact Vault address, anchored to an authenticated recent TESTNET Masterchain block and its exact shard descriptor, is not yet implemented/accepted. It must check the cell's account address, state hash, code hash, owner, Marketplace, verifier, buyer, order, principal, in-flight balances, active operation/query, status and consumed statements. It must reject outdated roots, missing links, untrusted flags and any state change since proof acquisition. Re-read immediately before submission because even a valid earlier proof cannot guarantee later immutability.

## Implementation boundary
- `v3-testnet-vault-account-proof.mjs`: authenticated *historical post-state* only; always `maySign:false`.
- `v3-testnet-current-vault-proof.mjs`: explicit current-state proof requirement; rejects caller-supplied `authenticatedCurrentShardAccount`, `latestMasterchainProofVerified` and `subsequentTransactionsExcluded` booleans. It is not a Merkle verifier yet.
- `v3-testnet-settlement-submission-gate.mjs`: independently verifies 3/3 signatures and authorized sender, but always rejects broadcasting; it cannot convert JSON flags into verified current state.
- `v3-testnet-signer-worker.mjs`: mode remains review-only; no secrets loaded when proof fails. No transaction submission is enabled.

## S08-05 component status
| Component | Status | Evidence boundary |
| --- | --- | --- |
| F01 network binding | Candidate source/emulator passed | Mainnet not authorized |
| F02 replay/bounce/expiry safety | Candidate source/emulator passed | Live recovery acceptance not demonstrated |
| F03 independent 3/3 | Partial | Offline quorum and historical chain evidence passed; fresh current Vault Merkle proof, operational custody, and fresh canonical settlement acceptance open |
| F04 reproducible contract provenance | Candidate-only | Final pinned source, StateInit and operator addresses must follow contract freeze |
| F05 custody/credit/failure controls | Targeted tests and historic fixture evidence passed | New-order independent recipient credit and operational residual-risk review open |
| S08 final release | NO-GO | No S09 or Mainnet transaction authorization |

This note does not authorize a new funded transaction or re-run past accepted trades.
