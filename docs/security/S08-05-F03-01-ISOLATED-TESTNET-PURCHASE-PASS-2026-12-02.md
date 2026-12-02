# S08-05 F03-01 — Isolated TESTNET Product 1 purchase and buyer NFT delivery PASS

Date: 2026-12-02 UTC. **Read-only evidence archive only. No additional blockchain transaction authorized.**

## Primary run

- GitHub Actions [#46784661779](https://github.com/jill0010/ton-marketplace/actions/runs/46784661779), job **143131433911**, branch `feature/reserve-refund-v3-audit`, commit **293d841544821681d3bf4757824eaaf617256fde**, event `workflow_dispatch`, run attempt **1**, conclusion **success**, completed 2026-12-02 01:08:41 UTC.
- Preflight: Product **1** deposited escrow and no existing order; Deployer buyer balance **18,851,797,536 nanoton** at preflight, required **260,000,000 nanoton** for the 0.21 TON attached purchase plus 0.05 TON balance buffer.
- `Broadcast at most one TESTNET purchase from Deployer buyer`: success. The single Acton invocation returned the expected completion marker. The workflow kept the detailed transaction trace in a runner temporary file and **did not archive a transaction hash**.
- `Observe actual order, buyer ownership, payouts and reserve without settlement claims`: success; all values below came from the Acton read-only chain getters, not inferred from the green workflow status.

## Observed state after purchase

| Getter / evidence | Value |
| --- | --- |
| Marketplace product ID | 1 |
| Marketplace order ID for product | 1 |
| Buyer | Deployer wallet `0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu` |
| Seller | Treasury wallet `0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0` |
| Product gross price | 0.01 TON |
| Processing reserve | 0.2 TON |
| Order status | 5 |
| Delivery status | 2 |
| Seller payout status | 2 |
| Platform payout status | 2 |
| NFT owner | Buyer (Deployer), getter `F03_POSTFLIGHT_BUYER_RECEIVED_NFT: true` |
| Marketplace reserve status | 2 |
| Coordinator reserve status | 2 |
| Per-order Vault status | 2 |
| Per-order Vault address | `kQBrQl9CfzSjcGheDIVRORiXWIcfxUoEyeaO5WL1UDbq_Qxi` |
| Vault reserve principal | 200,000,000 nanoton (0.2 TON) |
| Vault reserve in-flight | 200,000,000 nanoton |
| Vault reserve available | 0 |
| Settlement finality independently proven | **No** |

## Scope and remaining gates

**PASS:** One actual TESTNET purchase created order 1 and delivered the NFT to the distinct Deployer buyer. **Never rerun/rebroadcast the funded purchase**, including after any apparent transient read or workflow failure.

**Not yet demonstrated by this run:** transaction-hash receipt binding for seller/platform payout, independent finality of 3/3 settlement proofs, actual processing reserve refund reaching its intended recipient, and any compensating shortfall lifecycle. Vault `inFlight` is a book-keeping state and **not** proof of a completed refund.

Continue with **read-only receipt collection and reconciliation**, reuse existing 3/3 verifier and finality infrastructure, and do not repeat stages 1–5 or this purchase. F03-01 **OPEN**; S09 **NO_GO**; **no MAINNET transaction**.
