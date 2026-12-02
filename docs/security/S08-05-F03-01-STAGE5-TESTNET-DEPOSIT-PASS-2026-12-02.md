# S08-05 F03-01 — Stage 5 independent TESTNET NFT escrow deposit PASS

Date: 2026-12-02 UTC. This is a **read-only evidence archive**, not an authorization to perform additional transactions.

## Primary GitHub evidence

- [One-shot manual TESTNET deposit run #46778062577](https://github.com/jill0010/ton-marketplace/actions/runs/46778062577), job **143108650541**, commit **15b62e87e5923409c1883c8336117d9ee912d85d**, branch `feature/reserve-refund-v3-audit`, `workflow_dispatch`, **attempt 1**, GitHub conclusion **success**.
- Step `Confirm existing pending reservation and Treasury ownership (read-only)`: success. Preflight reported `reservationVerified: true`, `depositVerified: false` and NFT owner Treasury.
- Step `Submit exactly one TESTNET NFT deposit, Treasury signature only`: success; workflow confirmed marker `F03_ISOLATED_SINGLE_STEP_SUBMITTED: 5` in the Acton script log. This marker confirms script completion, **not** an independently archived NFT transfer transaction hash.
- Step `Read-only confirm NFT ownership, Active product and Deposited escrow`: success. Verified `reservationVerified: true` and `depositVerified: true`. NFT ownership was the pinned Escrow.

## On-chain state from successful postflight getters

| Item | Verified value |
| --- | --- |
| Network | TON TESTNET, global ID -3 |
| Product ID | 1 |
| Query ID | 20261201 |
| Escrow ID and record ID | 1 |
| NFT item | `0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764` |
| NFT owner | Escrow `0:60d2bf0313ecb0f791689b3167c723f8dde67ccb0d09bbdf210f304ad90e8558` |
| Marketplace product status | 2 (Active) |
| Marketplace product escrow ID | 1 |
| Escrow record status | 1 (Deposited) |
| Asset/product and asset/escrow indexes | 1 / 1 |
| Product price | 10,000,000 nanoton (0.01 TON) |
| nextProductIdV2 | 2 |
| nextQueryIdV2 | 20261202 |
| nextOrderIdV3 | 1 (no purchase occurred) |
| Read-only postflight | `reservationVerified: true`, `depositVerified: true` |

## Scope and safeguards

**Stage 5 independent listing/deposit sequence is complete.** Do **not** repeat Stage 1–5, or rerun the funded Stage 5 job. Existing product 1 is escrowed and Active; a second transfer attempt would be unsafe.

The read-only verifier emits `transactionSent:false` and `noTransactionSent:true` for **its own read-only code path**, not for the earlier separately completed transfer.

**Do not mark the complete F03-01 independent 3/3 settlement acceptance as closed from this listing proof alone.** No purchase, 3/3 settlement release, buyer receipt, payout, refunds or reserve compensation is proven by this run. Maintain **F03-01 OPEN / S09 NO_GO** until the originally required remaining settlement evidence is recorded; do not broaden the original S01–S10 framework. No MAINNET transactions.
