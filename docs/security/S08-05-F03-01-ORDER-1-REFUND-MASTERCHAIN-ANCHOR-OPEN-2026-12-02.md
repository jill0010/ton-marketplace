# S08-05 / F03-01 — Isolated Order 1 refund Masterchain finality: OPEN (read-only)

Date: 2026-12-02 UTC. **This is a gap report, not a release acceptance.**

## Proven evidence (do not repeat transactions)

- Order 1 purchase and buyer NFT delivery: [Actions 46784661779](https://github.com/jill0010/ton-marketplace/actions/runs/46784661779).
- Seller and platform beneficiary receipts: [Actions 46786163180](https://github.com/jill0010/ton-marketplace/actions/runs/46786163180).
- Vault 0.2 TON refund receipt matched to buyer: [Actions 46787120488](https://github.com/jill0010/ton-marketplace/actions/runs/46787120488).
- Both refund transactions and message Cells verified inside the exact full TESTNET shard-block bytes: [Actions 46788771529](https://github.com/jill0010/ton-marketplace/actions/runs/46788771529).
- Exact refund shard block:
  `(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9`.
- Vault transaction `1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6`, LT `113481270000025`; buyer transaction `6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347`, LT `113481270000027`; message hash `0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79`.

## NEW: historical MC discovery and blocker

- [Actions 46789198468](https://github.com/jill0010/ton-marketplace/actions/runs/46789198468), **PASS**, official pinned Lite Client: latest MC around `101670714`, latest shard for Vault `106861186`, **newer than** target refund shard `106856247`. This does not authenticate the historical target.
- [Actions 46789524587](https://github.com/jill0010/ton-marketplace/actions/runs/46789524587) **FAIL CLOSED** at historical MC discovery: TonAPI `utime` field was originally read as `now`; corrected at commit `67dd39d4`.
- [Actions 46789524587](https://github.com/jill0010/ton-marketplace/actions/runs/46789524587) after correction: dispatch UNIX time **1796173707**, historical MC candidate around `101666016`; no exact target-shard proof accepted.
- [Actions 46789700556](https://github.com/jill0010/ton-marketplace/actions/runs/46789700556), [46789999221](https://github.com/jill0010/ton-marketplace/actions/runs/46789999221), and [46790157250](https://github.com/jill0010/ton-marketplace/actions/runs/46790157250) inspected Lite Client diagnostics. The historical `getaccount` transcript was not accepted by strict `assertShardAccountProof` because the exact historical MC/shard descriptor pair was not found in the parsed evidence. Do **not** treat RPC MC lookup, account-state dumps, or a successful CLI exit status as proof of historical shard anchoring.
- The prior proof for old shard `103540951` cannot substitute for new shard `106856247`.

## Required next gate (no transactions)

Obtain an independently authenticated Masterchain block whose validated shard descriptor equals this exact target block, or establish a valid cryptographic ancestry chain from an authenticated later shard head to the exact target. Verify MC proof from the trusted testnet checkpoint or validated archived anchor, exact block hashes and account inclusion. Pin and archive actual proof bytes and validated Lite Client transcript. Only then consider a separate independent 3/3 attestation and settlement acceptance.

**As of this report:** Exact raw transaction inclusion **PASS**, Masterchain-to-target anchoring **UNPROVEN**, independent 3/3 proof **UNPROVEN**. **F03-01 OPEN; S09 NO_GO.** No further purchase, escrow, payout, refund or mainnet broadcast is authorized.
