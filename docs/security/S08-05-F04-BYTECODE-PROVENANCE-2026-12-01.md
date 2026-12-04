# S08-05 / F04 — Candidate Bytecode Provenance (2026-12-01)

**Disposition: PARTIAL PASS — candidate-only reproducibility and 3/3 Mainnet deploy configuration. Release gate: NO-GO.**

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

1. **3/3 Mainnet deploy policy:** the original source used `threshold: 2`; this was corrected to `threshold: 3` with a fail-closed CI guard. See the follow-up below. Independent signing operations are still NOT verified.
2. **Final source identity and complete compiler provenance:** the hash manifest pins this GitHub source commit and Acton version, but not a separately authenticated underlying compiler binary SHA-256 / Tolk dependency closure. An independently reconstructed build in a clean controlled environment remains unverified.
3. **StateInit and network-specific binding:** code-cell hashes alone do not verify constructor/storage data, identity of owner, treasury, verifier, vault, escrow, collection policies, network global id, or their computed StateInit contract addresses. Current mainnet deployment script sets `networkGlobalId: -239` for the verifier/coordinator and a unique nonce but is not executed here.
4. **On-chain comparison:** there is no deployed Mainnet candidate to compare with, and previous historical Testnet deployments use different source epochs. The evidence manifest explicitly marks historic on-chain hash comparison `NOT_ASSERTED`.
5. **S08-05 remaining gates:** F03-01 real operational separation of signers and F05 focused Marketplace/Escrow security assessment remain OPEN.

**Next release gate:** attest final pinned compiler binary and dependency inputs, review network-specific initialization and address bindings, and confirm independent 3/3 key custody. Do not merge, deploy or perform wallet actions in this evidence-only step.

## Follow-up: 3-of-3 Mainnet configuration fix and refreshed candidate (2026-12-01)

- Proposed Mainnet deploy script now uses `SettlementVerifierStorageV3 { threshold: 3 }` and asserts the deployed getter returns 3; commit [e7636413](https://github.com/jill0010/ton-marketplace/commit/e7636413e624bb44756ce15df7ce693ac0877d63). No deploy or signing performed.
- F04 CI now **rejects** an explicitly configured quorum other than three; commit [5fbde737](https://github.com/jill0010/ton-marketplace/commit/5fbde7378ceb5e12ea4e5e1d09dd225745fca27c).
- [Actions #46561962583](https://github.com/jill0010/ton-marketplace/actions/runs/46561962583) **completed SUCCESS** using exact source `5fbde7378ceb5e12ea4e5e1d09dd225745fca27c`; evidence [artifact 15445803033](https://github.com/jill0010/ton-marketplace/actions/runs/46561962583/artifacts/15445803033). All five production code-cell hashes remain **identical** to the table above, and two independent invocations matched.
- The earlier 2/3 Mainnet **deployment configuration** gap is resolved in this source snapshot, but the generic verifier implementation permits threshold=2 (for other configurations); this does not prove three independent signing operators. Maintain F03-01 as unresolved. No live contract was modified.

**Current reference candidate:** `5fbde7378ceb5e12ea4e5e1d09dd225745fca27c`. This supersedes the previously tested `832730b6...` source for F04 build provenance. Full F04 release provenance still requires immutable compiler-binary/dependency attestation, final-source freeze and approved StateInit/network configuration; S09 remains NO-GO.


## Follow-up: official Acton binary artifact provenance (2026-12-01)

- [Actions #46562625330](https://github.com/jill0010/ton-marketplace/actions/runs/46562625330) **SUCCESS**, exact source commit `5327d480072d5ea1595031444f65647cc2c591bc`. Archived evidence [artifact 15447140355](https://github.com/jill0010/ton-marketplace/actions/runs/46562625330/artifacts/15447140355).
- The read-only workflow independently downloaded the official Linux x86_64 Acton **v1.2.1** release archive and checked its GitHub-published SHA-256 digest `490d6763dcfe148e9c8346e3d56c398e950552d329a768b7e9168d4dd54afe3f`. It recorded the installed executable path and SHA-256, `acton --version`, the `Acton.toml` configuration, and the source-input SHA-256 values. **This attests to downloaded release integrity against the upstream GitHub release, not to a full reproducible build of the compiler from source or a mathematical link between the installed executable and the downloaded archive.**
- All five candidate code-cell hashes remain equal to the table above; two independent invocations agreed. `RELEASE_GATE=NO_GO` continues to be explicit in the manifest.
- No signing, transaction, deployment or live network mutation occurred.

## Initialization policy preflight (source-level, not executed StateInit)

- `MarketplaceReserveV3`: owner is explicit deployer; `escrowConfigured=false`, `coordinatorConfigured=false`, `treasuryConfigured=false` until configuration traces; `nextQueryId` is controlled by positive `V3_MAINNET_DEPLOYMENT_NONCE` (default 1).
- `NFTEscrowV2`: initial `owner=deployer`, `marketplace=marketplace.address` calculated from code + storage.
- `SettlementAttestationVerifierV3`: three distinct validator public keys required; `threshold=3`, `networkGlobalId=-239`, `epoch=1`, marketplace binding set to calculated marketplace address.
- `ReserveCoordinatorV3`: `owner=deployer`, `marketplace=marketplace.address`, `verifier` set to calculated verifier address, `networkGlobalId=-239`, `vaultCode` embeds compiled `ReserveVaultV3`.
- All addresses remain network-specific StateInit products: a code hash **does not** attest to full StateInit, future deployer's address or intended treasury. No actual Mainnet address prediction is certified here.

**Remaining F04 release blockers:** the installed compiler binary is now matched (see final follow-up); remaining gates are final approved StateInit inputs/address calculation and a source SHA freeze after F05. The original note above is retained as dated evidence. F03-01 independent signer custody and F05 independent custody/payout review remain open. S09 remains NO-GO.


## Follow-up: installed compiler exact binary match (PASS, 2026-12-01)

- [Commit 6b7dbbb9](https://github.com/jill0010/ton-marketplace/commit/6b7dbbb9aaaf636fbcff08f933060acb6b7cd380) added a fail-closed SHA-256 comparison between the installed `acton` executable and the `acton` member extracted in streaming mode from the verified upstream Acton v1.2.1 Linux x86_64 release archive.
- [Actions #46562995932](https://github.com/jill0010/ton-marketplace/actions/runs/46562995932) completed **SUCCESS**. Verified log: `PASS: installed Acton executable bytes equal the pinned official release archive binary`. Raw evidence artifact: [15446566901](https://github.com/jill0010/ton-marketplace/actions/runs/46562995932/artifacts/15446566901). All five compiled code hashes remained stable; repeat-compilation check succeeded.
- This closes the earlier **installed toolchain to upstream released binary** gap, but is **not** an independent compiler-from-source reproducibility proof or final release attestation.
- **Remaining F04:** require fully determined, externally approved deployer/treasury/three validator public keys and unique nonce; calculate and archive offline full StateInit and associated addresses; pin final source SHA after F05. Do not place private keys, wallet seeds, or signing instructions in the repository. No deployment or Mainnet transaction authorized.



## Follow-up: F05-fixed candidate offline provenance (2026-12-01)

- Source SHA: `4f361c5941685a26c6b8569deb55686b5aac06a7`, branch `feature/reserve-refund-v3-audit`.
- [GitHub Actions #46579660751](https://github.com/jill0010/ton-marketplace/actions/runs/46579660751) completed **SUCCESS**; [artifact #15454675288](https://github.com/jill0010/ton-marketplace/actions/runs/46579660751/artifacts/15454675288) archives source hashes, compiler attestation, compilation logs and the five-hash machine-readable manifest.
- `PASS: installed Acton executable bytes equal the pinned official release archive binary`; two independent candidate code-hash invocations matched (`repeat_compilation_match=true`). No wallet, signing, network broadcast or deployment.
- Fresh compiled code-cell hashes, hexadecimal:

| Contract | Candidate code hash |
| --- | --- |
| `MarketplaceReserveV3` | `3ade8c1a651d0b26f4f65c5cd12a91233ef79b6747550d5b76f50ec334738e98` |
| `NFTEscrowV2` | `b4672de5774209c33b39c6d20a2763749911b28484b5e3795cd8b165ea824f38` |
| `ReserveCoordinatorV3` | `61c4019e73d932099a7e9f1d2a6cc44769a0c67ca63f1946934186e7eb1b4a02` |
| `ReserveVaultV3` | `96c444d2fc2bc5635644c389297ade28dacf6ceef0e4e3f9c7f3b1cb7198f6a5` |
| `SettlementAttestationVerifierV3` | `b4cb9b874527773aa7d8f909879cf4721440ba631b8bbb5ca7b56bc979a6786b` |

- The F04 workflow's path filter now automatically reruns whenever one of the five production contracts, shared types, Acton.toml or Mainnet deployment script changes. It previously omitted production contract changes.
- **Scope:** candidate build/input integrity **PASS**. Complete Mainnet StateInit/data hash and resulting contract addresses **NOT ASSERTED** because final approved deployer, treasury, independently operated validator public keys and unique nonce are not fully accepted in F03-01. Do not mistake code-cell hash equality for StateInit or post-deployment evidence.
- **Release remains NO-GO** for S09. This is a reproducible candidate snapshot, not a final source freeze or deployment approval. A future production source change requires an updated manifest.


## Follow-up: deterministic four-contract offline StateInit fixture (2026-12-01)

- Implemented `contracts/marketplace/scripts/s08-f04-stateinit-offline.tolk` (commit [ea42599](https://github.com/jill0010/ton-marketplace/commit/ea42599d2e78252f6f1d458f6c97e6f9795da06d)); added a CI fixture gate and corrected its output parser in [d025923](https://github.com/jill0010/ton-marketplace/commit/d02592373367de8341c4e00a3a68ef7ca69c28a3).
- Final CI: [F04 offline provenance #46580132185](https://github.com/jill0010/ton-marketplace/actions/runs/46580132185), **SUCCESS**, after the initial parser failure on [#46580041958](https://github.com/jill0010/ton-marketplace/actions/runs/46580041958). The initial failure was in Python regex extraction; the Acton script itself produced all four StateInit hashes and corresponding contract addresses.
- The fixture provides **deployer and treasury as public example addresses, validator public-key integers 1, 2, 3 and nonce 42**. These three validator values are **DUMMY FIXTURE INPUTS, not genuine Ed25519 public keys, independent operators, or approved Mainnet material**. No wallet was loaded, no signature was generated, no network transaction or deployment occurred.
- Script reconstructs MarketplaceReserveV3, NFTEscrowV2, SettlementAttestationVerifierV3 and ReserveCoordinatorV3 full constructor data using the same structure as `deploy-v3-mainnet.tolk`. The CI runs the script twice, checks eight required hash/address outputs, their equality across runs, network ID -239 and quorum 3/3, and archives a fixture-only manifest with `release_approved=false`.
- This proves the **deterministic offline address-derivation path for fixture inputs**, not the final approved release StateInit. Final gate remains: F03-01 actual independent 3/3 signer custody, approved real public keys and deployment nonce, final network/storage/address comparison, source freeze, and separate authorization for S09. **S09 remains NO-GO.**
