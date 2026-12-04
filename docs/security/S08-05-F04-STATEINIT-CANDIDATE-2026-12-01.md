# S08-05 F04 — Candidate Mainnet StateInit Calculation (2026-12-01)

Disposition: **OFFLINE CANDIDATE PASS**, **Mainnet release NO_GO**.

## Evidence
- Workflow: https://github.com/jill0010/ton-marketplace/actions/runs/46713104139
- Artifact: https://github.com/jill0010/ton-marketplace/actions/runs/46713104139/artifacts/15523168821
- Source SHA: `17e268750abfd56d5d4f855b6fe4d61a48a4052d`, branch `feature/reserve-refund-v3-audit`.
- Acton 1.2.1, `acton build` success, offline `s08-f04-stateinit-offline.tolk` success, code-hash script success.
- Network global ID: -239, verifier threshold: 3. Candidate nonce: 2026120201. Public deployer/treasury supplied. All three supplied public keys were distinct and parsed successfully from 64-character hexadecimal into unsigned decimal integers. Their independent operational custody was NOT verified by this workflow.
- Workflow did not load wallet seeds, sign, query chain, submit transactions, or deploy.

## Derived candidate contract addresses
These are **offline addresses calculated from this exact source and inputs**, not deployed-contract addresses.

| Role | StateInit-derived candidate address |
| --- | --- |
| MarketplaceReserveV3 | `kQBONSdw_YnYLhnJQ0gOE3ic24q10NfRNUv00OXYda71kkOV` |
| NFTEscrowV2 | `kQDXOL5ZU5GEhYBLPPe3r2XFMsjBQJUoqoDu1tCoXju2n-nM` |
| SettlementAttestationVerifierV3 | `kQD5DhCj1Fe0vYP4KyrPRB1G8SzkxYLbffUbiFXK_9rO7gkt` |
| ReserveCoordinatorV3 | `kQC6Pnb_DC34hgFxSSXlKM2h_39JPDn1O0OPsuc-yHnUpxBB` |

## StateInit hashes (decimal as emitted by Acton)
- Marketplace: `34149332085610650244815814981593134948566086452842290886790921568337591547787`
- Escrow: `29567700607285160935164129408302643521654077097380925186529632804517893989691`
- Verifier: `37209501996022222262207965139701325163222906357515185207931987164702975283547`
- Coordinator: `8846226191000384097772598347496225493936467644962446879411400533103166293521`

## Release gates remaining
- F03-01: independent 3/3 verifier signer custody/operational attestation.
- F05: final security/release review; freeze the exact source and deployment inputs after changes cease.
- Verify exact source, compiled code, StateInit and planned deployment manifest are consistent at final release. Any source or approved public-key/nonce change invalidates these predicted addresses and requires offline derivation again.
- No Mainnet transactions authorized. Maintain **NO_GO**.
