# S09 controlled Mainnet live trade — acceptance (2026-12-07)

Status: PASSED for the controlled live trade and independent receipt reconciliation on the replacement V3 deployment. Proceed to S10 operational release preparation. This record is not a public checkout or unrestricted wallet authorization.

- Network: -239. Marketplace: 0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5.
- Product 1 / order 1, @svip662; production order UUID d9fc102b-d475-4649-b102-6899a720d3d7.
- Vault: 0:79af94293e8b009eae5916eacae90b5e78b1d3aa6cce40a24c94de184d5c2397.
- Accepted implementation: c06f6c15176e01a23df31eb93c14a1206d3e2693. Contracts, Frontend Build, Wallet Identity Audit and Mainnet Readiness CI passed.
- Production VPS observer: active; one completed candidate processed, orderCompleted=1, completedRejected=0, maySign=false, mayBroadcast=false. Subsequent polls found no pending candidates.
- Production DB independently read back: payment_state=finalized, nft_delivery_state=finalized, reserve_state=refunded, settlement_state=finalized; updated 2026-12-07T01:37:56.186488Z.

| Receipt | Amount (nanoTON) | Transaction hash | Verified masterchain seqno |
|---|---:|---|---:|
| Payment | 210000000 | c6a5ac9569d0e1b854dd90786e76c4916016340ed6be9d0f1785100fecea8029 | 110084513 |
| NFT delivery | n/a | 53d5498cfb5beba0c8e9ab9eab69f54a140a609ca5e6cc5f8d78da71aa1e8a4f | 110084513 |
| Seller payout | 9700000 | 424c50ebe408fb4caa6f795c1bdb5525afe99d81efc23e53e1af5ff50a4f042f | 110084513 |
| Platform payout | 300000 | 2d534d8366ca5a430a0fbd49dbc4de23e3e5c1cd789d661768261d9a7a858d44 | 110084513 |
| Buyer reserve refund | 200000000 | 79d1d95e79daee0175c80d6c1fdf2d7f62ec9d3cfe1d0efcbad490a4579e394d | 110084513 |
| Vault attestation callback | 200000000 (accounting, not a second refund) | bdd0a04600c250b45a49ee780f975dc6fa602e5620e615889e4d46aece03fc52 | 110096501 |

All six stored receipts have tx_success=true and recipient_finalized=true. The finality worker verified exact transaction inclusion and connecting original message Cells via the pinned native Mainnet verifier. The expired never-submitted statement was replaced without another wallet attempt. The accepted statement hash is 9597b56d3766f52267e78c16b3e004e77d0e29e83ad3f94429f6d91b8d9d3373.

## S10 handoff

The wallet submission gate still retains the previous order slot and the immutable attempt retains its original attempt_uncertain label. Do not delete/reset either; that label describes the historical submission attempt, not the now finalized order. The existing wallet-lane probe requires the exact previous Vault PAID state and exactly one seqno advancement before a new order can claim the lane. Its current availability has not yet been verified in this acceptance record.

Keep global release flags unchanged until explicit authorized go-live and coordinated configuration review. The controlled successful trade does not itself demonstrate unrestricted multi-order throughput or all incident paths. No new transaction or deployment is authorized by this record.
