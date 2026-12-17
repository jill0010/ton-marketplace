# R2 final candidate native replay report

Decision: NO_GO. Production verified: false. No new transaction authorized.

| Phase | Accepted candidate | Actual Contracts run |
|---|---|---|
| A historical bundle | 0e1b75d | [50012467757](https://github.com/jill0010/ton-marketplace/actions/runs/50012467757) |
| B raw TL proof route | cf772f0 | [50014829551](https://github.com/jill0010/ton-marketplace/actions/runs/50014829551) |
| C key block config | 4877679 | [50018006462](https://github.com/jill0010/ton-marketplace/actions/runs/50018006462) |
| D backward / Simplex | 001693e | [50019766377](https://github.com/jill0010/ton-marketplace/actions/runs/50019766377) |
| E stable config rotation, session and historic refund | d556193 | [50021662577](https://github.com/jill0010/ton-marketplace/actions/runs/50021662577) |

All five prior Contracts runs completed successfully. Batch E Core verification job 154196410347: 119/119 in the funding ABI Node test step, four workflow jobs success. Exact log excerpts:
- 2026-12-17T09:34:55.0555458Z R2 existing TESTNET refund native block/message component replay passed; no full checkpoint proof
- 2026-12-17T09:34:55.3301894Z ✔ standard Simplex groupNew derives session independently of supplied session (9.069445ms)
- 2026-12-17T09:34:55.3303019Z ✔ positive unchanged and rotating Catchain state proofs under same config (22.787133ms)
- 2026-12-17T09:34:55.3430611Z ✔ mixed raw route overshoot/backward archive restore and exact binding (15.33004ms)

Final candidate separates existing historical S08-F03 refund evidence from ChannelAdmission payment evidence. It reruns real pinned refund BOCs and message/transaction components, checks exact copied bytes and rejects type substitution and corrupted/missing evidence. For admission review it must reassemble actual archived signed job and state/transaction components before reading two exact MC routes (or one if shared anchor). Enforces cross-route same-height identity consistency, aggregate bounds, exact historical archive binding, no externally supplied success flags, derived standard sessions and link checks. Synthetic raw route tests demonstrate cross-anchor fork rejection, exact backup restore and corruption detection; positive derived-session fixture signs the independently computed standard ID and rejects a caller-selected session even with valid signatures. No positive full checkpoint-to-ChannelAdmission fixture yet. Final CI pending; this report does not claim final CI success.

## Open proof requirements

1. Actual raw authenticated checkpoint proof links and signatures for exact historical target, bounded native transport acquisition and independent replay; CLI success transcript is not a cryptographic proof.
2. Full native TL-B and Merkle virtualization/augmentation semantics, Key Block config transition, validator selection/hash and Catchain rotation reference vectors from pinned upstream. Current parser supports restrictive subsets; not an independent audit of TON.
3. Standard groupNew session preimage is candidate-only. Active consensus mode, session options, unsafe overrides, vertical changes, candidate-parent finality and native reference vectors require independent validation.
4. Positive historical ChannelAdmission original 3/3 signed job, both transaction BOCs, account preimages, trusted config and raw checkpoint proof. S08-F03 Vault refund is a different protocol, not an accepted admission payment. No new transaction permitted.
5. Current finalized state/freshness and independent live signer custody; local backups are not external WORM.
6. R1 production funds safety, production permissions/runtime audit, physical wallet and Telegram observer and independent final review remain open.

All eight blockers in V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json remain not_verified, specifically native_positive_chain_proof. Final R2 candidate CI success cannot close this blocker. No contract/deployment, production database or runtime switch changed. No broadcast, new transaction, refund, actual delivery or trade. NO_GO remains mandatory. R3 isolated candidate work only after final CI success; never bypass R1/R2 production prerequisites.
