# S08-05 F03-01 — Order 1 payout receipts independently verified (TESTNET)

Date: 2026-12-02 UTC. Read-only evidence from GitHub Actions [46786163180](https://github.com/jill0010/ton-marketplace/actions/runs/46786163180), job 143136549073, successful. The workflow was introduced by [18a9d805](https://github.com/jill0010/ton-marketplace/commit/18a9d80563ca1affb2a56dcbb314e9165c81cd6b). No blockchain transaction was initiated.

## Verified on-chain output messages and beneficiary inbound transactions

- Marketplace transaction hash: `271f5788510ad61f46b489bc720dedc4aed7e3d67764ff31404af26f2f33cf19`. Two payouts reference **Order 1**, opcodes `0x71b00101` seller and `0x71b00102` platform.
- **Seller:** 9,700,000 nanoton (**0.0097 TON**) outgoing message hash `ada98f630799848840d114092c5db4b3c7826ab530a5b22555aeae9191d67450`, matched Treasury inbound transaction hash `332e669a61ad4f109fd2bf225f0399f7f3b89ac0b2a113b4ae7099a8f232402e`.
- **Platform:** 300,000 nanoton (**0.0003 TON**) outgoing message hash `8d83d6ac03082239496435d9a52210443854f0bdb7bde468307a65f41940e2c5`, matched Treasury inbound transaction hash `4f561dc377118a81d911f980e1cd16c548df688510ba1ed3b4c6d887fa6a96c5`.
- Both beneficiary addresses equal Treasury `0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0`. Marketplace testnet address `kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM`.
- Matched outgoing and incoming message hashes, sender/destination, order body opcode, and non-aborted recipient transactions. History was retrieved through TonAPI testnet, with TON Center read-only fallback. Marketplace history scanned: 11 transactions. One unambiguous seller match and one unambiguous platform match.

## Remaining S08 gates

**PASS:** Existing Product 1 Order 1, buyer NFT ownership, seller payout receipt, platform payout receipt.

**NOT PROVEN:** 0.2 TON reserve refund's actual receiving transaction, independent 3/3 final settlement proof and inclusion/finality. Earlier postflight reported Vault principal 200,000,000 nanoton, in-flight 200,000,000, available 0; **in-flight does not prove received/refunded**. Do not rerun purchase or NFT transfer. Do not send mainnet transactions. F03-01 OPEN and S09 NO_GO until evidence supports release.
