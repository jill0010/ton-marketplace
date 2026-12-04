# S08-05 F03-01 — Order 1 TESTNET exact shard-block transaction inclusion PASS

**Read-only evidence.** 2026-12-02 UTC. GitHub Actions [46788771529](https://github.com/jill0010/ton-marketplace/actions/runs/46788771529), job **143145519357**, workflow commit `8b6205bafb1e143f720c088276437dc9706d3d26`, completed successfully. Evidence artifact is retained by GitHub Actions. No wallet or transaction broadcast.

## Exact shard block

`(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9`

The workflow downloaded the raw shard block via checksum-pinned official testnet Lite Client, verified block file SHA-256 and root Cell hash, and extracted both account/LT/hash-exact transaction Cells using the existing `v3-testnet-block-inclusion.mjs`.

- Vault account `0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd`, LT `113481270000025`, transaction `1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6`.
- Buyer account `0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d`, LT `113481270000027`, transaction `6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347`.
- Exact outbound/inbound refund Message Cell hash `0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79`.
- Refund `200000000` nanoton (0.2 TON); `transactionIncludedInExactBlock:true` for both and `exactMessageAndAmountVerified:true` returned by existing `v3-testnet-refund-message-binding.mjs`.
- The source/destination, amount, no-bounce flags and transaction success conditions are checked from raw transaction Cells.

**Boundary:** These results independently bind two exact transaction Cells to the supplied shard-block bytes and to one another. The workflow deliberately does **not** authenticate this shard block from an independently trusted Masterchain proof. The underlying verifier returns `cryptographicTransactionInclusionVerified:false` until authenticated anchoring. **S08 F03-01 remains OPEN and S09 remains NO_GO** until verified Masterchain -> shard anchoring and independent 3/3 settlement proof. No further purchase, deposit, refund or mainnet broadcast is authorized.
