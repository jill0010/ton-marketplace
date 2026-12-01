# S08-05 / F04 — Candidate Bytecode Provenance (2026-12-01)

**Disposition: PARTIAL PASS — candidate-only reproducibility. Release gate: NO-GO.**

## Scope and immutable evidence

- Source branch: `feature/reserve-refund-v3-audit`
- Exact candidate source tested: `832730b6ff1994093eab644ee070b88019f66f04`
- GitHub Actions completed successfully: https://github.com/jill0010/ton-marketplace/actions/runs/46561767384
- Evidence artifact: https://github.com/jill0010/ton-marketplace/actions/runs/46561767384/artifacts/15445644242
- Toolchain: `Acton.toml` selects Acton **1.2.1**; action `ton-blockchain/setup-acton@0f9f436843d740466cae2d7411ff59072dde942e`. Actions log confirms installed Acton 1.2.1.
- Build: `acton build` success; `acton script scripts/s08-f04-code-hashes.tolk` invoked twice; canonical 256-bit code hashes agree between runs.
- This run is offline (no wallet, signature, network query, transaction, deployment, or release approval). Source checksums, `Acton.toml`, tool version, compiler output and manifest are archived.

## Five compiled production code hashes (TON cell root hash, hexadecimal)

| Production contract | Code hash |
|---|---|
| `MarketplaceReserveV3` | `ad3dee71e21d733399b82421d16bc74268f47c9ac068b73ba159a0aba64650eb` |
| `NFTEscrowV2` | `b4672de5774209c33b39c6d20a2763749911b28484b5e3795cd8b165ea824f38` |
| `ReserveCoordinatorV3` | `61c4019e73d932099a7e9f1d2a6cc44769a0c67ca63f1946934186e7eb1b4a02` |
| `ReserveVaultV3` | `96c444d2fc2bc5635644c389297ade28dacf6ceef0e4e3f9c7f3b1cb7198f6a5` |
| `SettlementAttestationVerifierV3` | `b4cb9b874527773aa7d8f909879cf4721440ba631b8bbb5ca7b56bc979a6786b` |

**Do not use any earlier deployed code hash as proof that this revised candidate is deployed.** A candidate rebuild must be repeated after any production contract or compiler input changes.

## Release blockers not discharged by reproducible compilation

1. **3/3 signer policy is not enforced by the current proposed Mainnet deployment configuration.** `contracts/marketplace/scripts/deploy-v3-mainnet.tolk` constructs `SettlementVerifierStorageV3 { threshold: 2 }`, while `contracts/marketplace/contracts/SettlementAttestationVerifierV3.tolk` allows `storage.threshold >= 2 && storage.threshold <= 3`. This implements a 2/3 policy for that deployment even though the intended release policy requires 3/3. This needs an explicit candidate source fix and regression test before Mainnet release. No Mainnet action was taken.
2. **Final source identity and complete compiler provenance:** the hash manifest pins this GitHub source commit and Acton version, but not a separately authenticated underlying compiler binary SHA-256 / Tolk dependency closure. An independently reconstructed build in a clean controlled environment remains unverified.
3. **StateInit and network-specific binding:** code-cell hashes alone do not verify constructor/storage data, identity of owner, treasury, verifier, vault, escrow, collection policies, network global id, or their computed StateInit contract addresses. Current mainnet deployment script sets `networkGlobalId: -239` for the verifier/coordinator and a unique nonce but is not executed here.
4. **On-chain comparison:** there is no deployed Mainnet candidate to compare with, and previous historical Testnet deployments use different source epochs. The evidence manifest explicitly marks historic on-chain hash comparison `NOT_ASSERTED`.
5. **S08-05 remaining gates:** F03-01 real operational separation of signers and F05 focused Marketplace/Escrow security assessment remain OPEN.

**Next security-critical code change:** enforce and regression-test the required 3/3 Mainnet settlement signer threshold before freezing a new F04 source SHA. Do not merge, deploy or perform wallet actions in this evidence-only step.
