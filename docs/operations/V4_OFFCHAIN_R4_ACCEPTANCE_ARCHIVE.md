# R4 candidate acceptance archive

2026-12-17 — feature/v4-unified. Candidate CI PASS; production NO_GO. Accepted code [7c4540f1f51e826cec85221fad0a1f3e92bf64f1](https://github.com/jill0010/ton-marketplace/commit/7c4540f1f51e826cec85221fad0a1f3e92bf64f1).

| Batch | Commit | Verified run | Scope |
|---|---|---|---|
| A | [f0a523f](https://github.com/jill0010/ton-marketplace/commit/f0a523f6ef34cf3a0d5ea134e7e7ac014255a24b) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50034781241) | WORM and signed manifests |
| B | [3313bee](https://github.com/jill0010/ton-marketplace/commit/3313beea1cc40bff431ad8a7f9f867fe4b14c532) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50036537930) | signed receipts and encrypted evidence |
| C | [3b703bb](https://github.com/jill0010/ton-marketplace/commit/3b703bbb462ca3d78eaeb82f2adf277772f06a7a) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50038145782) | backup and key recovery |
| final | [7c4540f](https://github.com/jill0010/ton-marketplace/commit/7c4540f1f51e826cec85221fad0a1f3e92bf64f1) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50039552838) | joint recovery |

All final workflow jobs succeeded. Selected original Core verification log excerpts:

```text
2026-12-17T11:14:23.8497542Z R4 final: 13 public + 2 encrypted, 17 exact versions, 28 stages / 37 workflows, dual approval, no primary or transaction
2026-12-17T11:14:24.1638190Z R4 final: wrong signed capsule, stale head, forged receipt, partial restore and consumed approval rejected
2026-12-17T11:14:24.1666888Z ✔ R4 final end-to-end: authenticated backup, independent pins, dual approval, decrypt-only recovery and no primary (210.568936ms)
2026-12-17T11:14:24.1668102Z ✔ R4 final rejects forged backup receipts, validly signed wrong recovery capsule, and partial restore after approval (316.734337ms)
2026-12-17T11:14:24.4961753Z ℹ tests 144
2026-12-17T11:14:24.4962365Z ℹ pass 144
2026-12-17T11:14:24.4962624Z ℹ fail 0
```

The two stores, receipts, key service and recovery vault are same-process fixtures, not independent live cloud services. Real AES-GCM protects synthetic evidence in tests; actual external WORM, IAM, durable key escrow, external checkpoint and physical restore are not verified. See [final NO_GO report](https://github.com/jill0010/ton-marketplace/blob/7c4540f1f51e826cec85221fad0a1f3e92bf64f1/docs/operations/V4_OFFCHAIN_R4_FINAL_NO_GO.md). All eight [release blockers](https://github.com/jill0010/ton-marketplace/blob/7c4540f1f51e826cec85221fad0a1f3e92bf64f1/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json) remain not_verified. No actual payment, trade, ownership transfer, refund, fund migration or production deployment. Archive indexes runs and selected logs, not an external immutable store. No more R4 simulation batches. R5 physical wallet readiness only.
