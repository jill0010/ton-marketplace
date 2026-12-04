# S08-05 F03-01 — Independent TESTNET Order 1 reserve refund: RPC receipt matched

Observed 2026-12-02 UTC. Source: GitHub Actions [#46787120488](https://github.com/jill0010/ton-marketplace/actions/runs/46787120488), job **143139846013**, commit `72f6241ad58bf5e599259c5709f1917cab439db5`. Run status and all steps SUCCESS. **Read-only. No new blockchain transaction.**

## Exact observed identity and source

- Network global ID: **-3** (TON TESTNET).
- Order: **1**.
- Vault: `kQBrQl9CfzSjcGheDIVRORiXWIcfxUoEyeaO5WL1UDbq_Qxi`; raw `0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd`.
- Buyer: `0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu`; raw `0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d`.
- Refund amount: **200,000,000 nanoton (0.2 TON)**.
- Vault dispatch transaction hash: `1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6`, LT `113481270000025`.
- Outgoing message hash: `0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79`.
- Buyer's **unique matched inbound transaction** hash: `6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347`, LT `113481270000027`.
- Inbound `bounced=false`, compute `exit_code=0`; response fields `aborted=null` and `dispatchAborted=null` mean those indicators were not supplied (do not infer an independent non-aborted execution proof solely from null).
- Raw outgoing body: `b5ee9c720101010100230000417273050600000000000000010000000000000001000000000000000140bebc2008`.
- TonAPI testnet history scanned: 2 Vault transactions, 459 buyer transactions. One matching outbound/inbound refund candidate.

## Assurance and next gate

**PASSED:** Account-history corroboration: exactly one Vault-to-buyer refund message and matching 0.2 TON inbound recipient transaction, linked by identical message hash, amount and addresses. The 0.2 TON refund was observed at the buyer account; do not repeat it.

**NOT YET PASSED:** authenticated shard-block inclusion, validated Masterchain anchoring, and independent 3/3 finality. The script explicitly recorded `refundFinalityVerified:false`, `maySign:false`, `retryAuthorized:false`. Reuse `v3-testnet-refund-message-binding.mjs`, `v3-testnet-block-inclusion.mjs`, and existing finality evidence workflows rather than deploying new contracts or signing new transactions. F03-01 OPEN and S09 NO_GO pending independent finality.

Do not broadcast purchase, NFT transfer, refund or mainnet operations.
