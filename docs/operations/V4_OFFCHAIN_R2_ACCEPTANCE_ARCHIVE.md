# R2 candidate acceptance archive

2026-12-17 — feature/v4-unified. Candidate CI PASS; production NO_GO. Accepted code [a424511d664c5e7b322ba62f1a73aa19a3e13349](https://github.com/jill0010/ton-marketplace/commit/a424511d664c5e7b322ba62f1a73aa19a3e13349).

| Batch | Commit | Verified run | Scope |
|---|---|---|---|
| A | [0e1b75d](https://github.com/jill0010/ton-marketplace/commit/0e1b75d3939f7f2af73cd56457a4d946ac709d44) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50012467757) | historical bundle |
| B | [cf772f0](https://github.com/jill0010/ton-marketplace/commit/cf772f0985abffae27c968e35d2b42b3a22104c6) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50014829551) | raw TL routes |
| C | [4877679](https://github.com/jill0010/ton-marketplace/commit/487767907a01c61230e9e932be77575ee223c13c) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50018006462) | key-block config |
| D | [001693e](https://github.com/jill0010/ton-marketplace/commit/001693e909bc5df9157ec73852e3f094a9e30647) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50019766377) | backward / Simplex |
| E | [d556193](https://github.com/jill0010/ton-marketplace/commit/d55619313f2cbe785488435519bf6763e9180811) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50021662577) | stable rotation / historical refund |
| final | [a424511](https://github.com/jill0010/ton-marketplace/commit/a424511d664c5e7b322ba62f1a73aa19a3e13349) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50023149228) | cross-anchor conflict / evidence domain separation |

All four final jobs succeeded. Core verification selected original log excerpts:

```text
2026-12-17T09:43:20.4067676Z R2 final existing TESTNET refund components match exact copied bytes; admission and consensus remain blocked
2026-12-17T09:43:20.4224954Z ✔ content-addressed but fabricated admission bundle cannot become historical proof (10.209499ms)
2026-12-17T09:43:20.4427834Z ✔ Simplex final-vote signatures bind exact candidate, slot and session; notarize cannot finalize (22.250313ms)
2026-12-17T09:43:20.4440090Z ✔ final cross-anchor exact archived routes reject fork, substitution and corrupted restore (49.130011ms)
2026-12-17T09:43:21.7125337Z ℹ tests 122
2026-12-17T09:43:21.7126377Z ℹ pass 122
2026-12-17T09:43:21.7126713Z ℹ fail 0
```

122/122 refers to the funding ABI Node step, not all workflow tests. Existing S08-F03 refund BOCs are a distinct testnet historical component, never proof of ChannelAdmission payment. No positive full raw checkpoint-to-admission proof, authenticated ADNL capture, complete Key Block config/consensus/session transition, independent native vectors, or current finality. Local archive is not external WORM. All eight release blockers remain not_verified including native_positive_chain_proof and P2.4 funds safety. See [final report](https://github.com/jill0010/ton-marketplace/blob/a424511d664c5e7b322ba62f1a73aa19a3e13349/docs/operations/V4_OFFCHAIN_R2_FINAL_NO_GO.md) and [unchanged blocker manifest](https://github.com/jill0010/ton-marketplace/blob/a424511d664c5e7b322ba62f1a73aa19a3e13349/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json). R3 isolated candidate only; no deployment, actual payment, transaction, trade, refund or runtime permission change. This archive indexes runs and selected logs, not complete raw immutable evidence.
