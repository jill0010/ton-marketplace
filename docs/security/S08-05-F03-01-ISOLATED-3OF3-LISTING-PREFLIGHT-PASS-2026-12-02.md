# S08-05 F03-01 Isolated 3/3 Treasury listing preflight — PASS (read-only)

Source run: https://github.com/jill0010/ton-marketplace/actions/runs/46756786100 , job 143034416775, source commit 5482d6cbac031054364591cd570016f90c45e2b7. All checks passed on 2026-12-01 UTC (2026-12-02 Singapore).

- TESTNET network global ID -3, verifier threshold 3, epoch 1.
- Four pinned candidate accounts active; reported code BOC hashes: Marketplace `3ade8c1a651d0b26f4f65c5cd12a91233ef79b6747550d5b76f50ec334738e98`, Escrow `b4672de5774209c33b39c6d20a2763749911b28484b5e3795cd8b165ea824f38`, Verifier `b4cb9b874527773aa7d8f909879cf4721440ba631b8bbb5ca7b56bc979a6786b`, Coordinator `61c4019e73d932099a7e9f1d2a6cc44769a0c67ca63f1946934186e7eb1b4a02`. Note: these are observed code hashes, not newly compared against pinned build artifacts by this specific workflow; separate F03 deployment evidence supports those identities.
- Owner/binding getters match deployer, Treasury, Escrow, Coordinator, Verifier and Marketplace as expected.
- Marketplace nextProductIdV2=1; nextOrderIdV3=1; **nextQueryIdV2=20261201**, not 1.
- NFT item `0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764`: initialized -1, index 1, collection `0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc`, current owner `0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c` (Treasury).
- assetEscrowIdV2 and assetProductIdV2 returned unallocated null; no listing/deposit yet.
- Actual output flags: `checksPassed=true`, `listingAuthorized=false`, `transactionReady=false`, `noTransactionSent=true`, `mainnetApproved=false`.

## Next operation and safety requirements

The existing `listTestFixture` function attempts multiple funded owner-configuration, publish and NFT-transfer messages in one invocation, using wallets `deployer` and `treasury`. This function must **not** be run as a one-shot automated funded workflow: a partial failure followed by rerun risks duplicate effects or NFT custody divergence. Before sending, split into explicit one-operation manual steps, with live same-run preflight, exact query/product identity and status verification, no retry for ambiguous sends, and read-only reconciliation of receipts at each step. Existing NFT is Treasury-owned. Treasury as both seller and fee recipient introduces same-wallet payout accounting; verify distinct transaction hashes, not balance changes alone. Wallet secrets must remain GitHub Secrets, never logs or repository.

F03-01 remains OPEN. S09 remains NO_GO. No mainnet or Testnet transactions authorized by this report.
