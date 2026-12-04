# S08 F05 — Offline settlement domain regression acceptance (2026-12-01)

**Scope: PASS for the implemented offline network-domain and existing focused emulator regressions only. F05 overall: OPEN; S09 Mainnet: NO_GO.**

## Evidence

- Candidate source SHA: `1ec4f48d1ae35bc612fa57cda5c766ac4d34b58d`.
- F05 focused job: https://github.com/jill0010/ton-marketplace/actions/runs/46715548358 (completed **success**, first attempt), job 142886490873.
- Artifact: https://github.com/jill0010/ton-marketplace/actions/runs/46715548358/artifacts/15521394768 (`s08-f05-focused-security-regression`).
- The pinned Acton build succeeded; **172 passed in 27 files**, per raw job log.
- The explicit offline settlement network-domain Node suite ran and reported **4 tests passed, 0 failed**, including `explicit mainnet offline domain rejects cross-network packets and default testnet assembly`.
- Existing RPC corroboration versus cryptographic finality tests also passed; these **do not** establish authenticated actual beneficiary receipt.

## Security boundary

`v3-settlement-statement.mjs` now accepts only explicit allowed network IDs `-3` and `-239` (defaulting to testnet); `v3-independent-settlement.mjs` requires the requested domain to match the statement and defaults to testnet. The approval of this isolated offline test does not grant mainnet transaction or signer authority.

## Outstanding F05 gates

- **F05-01:** independently authenticated official NFT item ownership / actual buyer delivery for a new production-path transfer. Existing emulator owner assertions are valid within scope, not a mainnet proof.
- **F05-02:** recipient inbound credit and transaction inclusion/finality, cryptographically anchored to trusted Masterchain/shard proofs; matching outbound/inbound RPC records must remain `payoutFinal=false`.
- **F05 operational scope:** independent reviewer signoff, reproducible per-signer evidence and release risk acceptance, final source freeze/provenance after all changes.

Do not repeat already successful tests or historical funded purchases without a concrete new defect. No contract deployment, wallet signing, or network transaction was performed in this acceptance. S09: NO_GO.
