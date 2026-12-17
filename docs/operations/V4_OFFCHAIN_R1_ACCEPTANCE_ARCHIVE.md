# R1 isolated candidate acceptance archive

2026-12-17 — branch feature/v4-unified — accepted code [9e01108cdb4b0262d2ee6918ea52108eab68f8df](https://github.com/jill0010/ton-marketplace/commit/9e01108cdb4b0262d2ee6918ea52108eab68f8df).

**Candidate CI PASS. Production NO_GO. Production verified: false.** All eight release blockers remain not_verified, including P2.4 contract release prerequisites. No production configuration or database accessed.

| Phase | Accepted commit | Verified Contracts | Scope |
|---|---|---|---|
| R1 A | [b3264e6](https://github.com/jill0010/ton-marketplace/commit/b3264e6148ee15f1ea2205d3dbbf91ee568fa9a4) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50003469877) | Exhausted liability, unknown funds, conservation |
| R1 B | [3f39dcc](https://github.com/jill0010/ton-marketplace/commit/3f39dcc558c41fb7a86309d730c79f130432b52b) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50005162901) | Dual fixture signatures, local journal and cross-asset claims |
| R1 C | [f63ae29](https://github.com/jill0010/ton-marketplace/commit/f63ae29f6b6d784c08d968586c8c5825f745d29d) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50006537196) | Normalized fee accounting and reserve pressure |
| R1 D | [71ef044](https://github.com/jill0010/ton-marketplace/commit/71ef044f7cb08c8e2c6a5003c05bddd9da25b1a8) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50008279299) | Winner allocation and reopening denial |
| R1 final | [9e01108](https://github.com/jill0010/ton-marketplace/commit/9e01108cdb4b0262d2ee6918ea52108eab68f8df) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50010441828) | Cross-module regression and explicit false fee-bound flag |

Final run four jobs success. Core verification selected exact log excerpts:

```text
2026-12-17T08:30:36.8270187Z ✔ eight isolated processes contend for one cross-asset hash claim; no second review (276.66271ms)
2026-12-17T08:30:37.3981735Z ✔ signed inventory, persistent review, fee and winner review bind same account; reopening denied (71.892456ms)
2026-12-17T08:30:37.3983322Z ✔ exhausted receipt and unknown gross remain protected through whole review (24.727714ms)
2026-12-17T08:30:37.3984648Z ✔ 128-order boundary and deterministic fee rounding conservation (281.033459ms)
2026-12-17T08:30:38.5331780Z ℹ tests 103
2026-12-17T08:30:38.5332433Z ℹ pass 103
2026-12-17T08:30:38.5332632Z ℹ fail 0
```

Original 27716c8 failed one assertion: missing explicit liveFeeBoundsVerified false. 9e01108 corrected the output and strengthened guard without deleting assertions. Original contract code and StateInit unchanged. 103/103 refers to the independent funding ABI Node test step, not the entire workflow test count. Evidence is indexed links and excerpts, not full raw logs or external WORM.

R1 remains an offline fixture review, not executable migration/settlement/reopening. Native fee proofs and complete trace attribution, storage/gas bounds, exhausted and unclassified liability recovery, independent payout finality, versioned registry continuity, distributed global claims and independent security review remain mandatory. R2 candidate work may proceed without closing any blocker. See [R1 final NO_GO report](https://github.com/jill0010/ton-marketplace/blob/9e01108cdb4b0262d2ee6918ea52108eab68f8df/docs/operations/V4_OFFCHAIN_R1_FINAL_NO_GO.md) and [unchanged blocker manifest](https://github.com/jill0010/ton-marketplace/blob/9e01108cdb4b0262d2ee6918ea52108eab68f8df/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json). No transaction or production activation authorized.
