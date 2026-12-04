# F03-01 Order 1 TESTNET refund finality evidence — PASS (composed proof)

2026-12-02 UTC. Read-only. Supersedes the historical anchor OPEN finding, not the overall F03-01 gate.

- [46788771529](https://github.com/jill0010/ton-marketplace/actions/runs/46788771529): original shard bytes, exact Vault and buyer transaction Cells, shared refund message and 200000000 nanoton verified.
- [46794871985](https://github.com/jill0010/ton-marketplace/actions/runs/46794871985): exact raw MC shard descriptor match.
- [46795110195](https://github.com/jill0010/ton-marketplace/actions/runs/46795110195), commit 94f605a55263039073fd445f3b111a5b31a2e643: complete official proof chain from previously authenticated MC 98361604; exact raw MC descriptor rechecked; all steps passed.
- MC: `(-1,8000000000000000,101666015):676A5BE3AAD1FE0335DFF8FDF1F3093F27600D873F0B6CFA74B1B7D04E744576:F6AAA80D06330CD35DE96A1513DB2459DC544DA6092FB6583440C9395A40D32D`
- Shard: `(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9`
- Refund message: `0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79`.

The matching full shard identities compose the previously verified transaction inclusion with the authenticated MC anchor. This is an evidence-level conclusion, not a new on-chain settlement or a change to the verifier's runtime authorization flags.

## Remaining gate
Offline possession quorum already passed (46745330110); it is not a settlement signature. Returned forms review records missing common canonical statement, operation/query identifiers, digest/expiry, actual independent settlement signatures, access/recovery evidence and reviewer approval. Prepare the exact non-broadcast TESTNET statement using existing contract encoding and independently reviewed proof references. Do not fabricate signatures or custody evidence. No repeat purchase/deposit/refund, no mainnet transaction. F03-01 OPEN; S09 NO_GO.
