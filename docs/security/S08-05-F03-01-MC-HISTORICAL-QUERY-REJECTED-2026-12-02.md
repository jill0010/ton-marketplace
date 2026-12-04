# F03-01 historical Masterchain proof route: stop repeating unsupported historical getaccount

Date: 2026-12-02 UTC. This note supersedes the prior discovery-only attempts without changing any successful Order 1 transactions.

## Verified existing evidence
- Order 1 buyer NFT delivery: [run 46784661779](https://github.com/jill0010/ton-marketplace/actions/runs/46784661779)
- Seller/platform receipts: [run 46786163180](https://github.com/jill0010/ton-marketplace/actions/runs/46786163180)
- 0.2 TON Vault-to-buyer refund receipt: [run 46787120488](https://github.com/jill0010/ton-marketplace/actions/runs/46787120488)
- Two exact original transaction Cells included in byte-verified TESTNET shard block 106856247: [run 46788771529](https://github.com/jill0010/ton-marketplace/actions/runs/46788771529)
- Exact shard block: `(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9`

## Specific evidence blocker
- [run 46790157250](https://github.com/jill0010/ton-marketplace/actions/runs/46790157250) requested historical MC seqno 101666016. The Lite Client diagnostic instead showed a latest MC seqno 101671810 and `BLK#2=(-1,...,0)`, without the expected historical MC/shard descriptor line.
- [run 46791010694](https://github.com/jill0010/ton-marketplace/actions/runs/46791010694) with commit `14b66b2757b97d0d210ecaa4a61a13ff15da0f65` failed closed across candidate MC blocks: `F03_HISTORICAL_MC_NOT_HONORED`. Not a valid historical anchor.
- The current generic `getaccount <account> <mc>` invocation must **not** be treated as having authenticated the requested historical MC if the verified output does not identify that MC and the exact refund shard. The actual run did not satisfy this requirement.

## Required next action (STRICTLY READ ONLY)
1. Use a proven authenticated archival Masterchain-to-shard descriptor proof or an authenticated ancestry chain for refund shard block 106856247. Ensure the official Lite Client (or independently verified proof parser) actually uses the specified historical MC identity. Reject unproven RPC lookups and latest-state fallbacks. Do not reuse old historical shard 103540951 as evidence for this Order 1.
2. Bind the *verified* MC/shard anchor to the original transaction Cell and refund message proofs already archived.
3. Evaluate independent 3/3 threshold attestation and operational independence separately; a valid shard inclusion alone is not 3/3 verification.

**Current gate:** exact refund transaction and amount evidence PASS, historical MC/shard anchor UNPROVEN, 3/3 acceptance UNPROVEN; **F03-01 OPEN / S09 NO_GO**. No further NFT deposit, purchase, payout, refund or mainnet transaction may be broadcast for this work.
