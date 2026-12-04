# S08-05 / F03 — New isolated 3/3 order preflight (read-only)

Evidence: https://github.com/jill0010/ton-marketplace/actions/runs/46751378106 (successful job `143015138986`) on commit `449b0e4716d855e97c4d9ade40e000c48d89e165`.

## Observations

- Testnet deployer `0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu`: balance **19,003,595,859 nanotons** = 19.003595859 TESTNET TON; historical preflight minimum 2 TON met.
- Testnet treasury `0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0`: balance **20,105,637,563 nanotons** = 20.105637563 TESTNET TON; historical preflight minimum 1.8 TON met.
- Historical NFT `0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764`: current getter owner `0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c`, equals **treasury**, not deployer.
- Prior isolated 3/3 Marketplace read-only run https://github.com/jill0010/ton-marketplace/actions/runs/46750838846 found `nextOrderIdV3=1` (zero orders allocated), verifier global network -3/epoch1/threshold3 and 3 pinned public keys matching.

## Decision and blockers

**No transaction was sent. NOT READY TO LIST.** Historical balance thresholds are not a new trade funding approval; ownership is not with the deployer seller used by historical listing scripts. Reusing the historical listing workflow without addressing custody and seller role would fail or target an incompatible topology. Do not transfer NFT merely to satisfy a script, do not run a funded transaction automatically, and never reuse the historical settled 2/3 order as new 3/3 settlement evidence.

For the next isolated testnet scenario, decide and separately approve: (a) a treasury-owned seller test or an independently authorized transfer to an actual seller; (b) a compatible asset and collection policy; (c) exact new topology addresses and wallet signer roles, fees and limits; (d) one-shot listing, escrow, purchase and bounded settlement proof flow with read-only checks between broadcasts. Before signing a canonical settlement statement, all three operators independently verify the same fresh chain-finality evidence and independent reviewer checks actual custody/recovery controls. Do not commit any seed or mnemonic.

F03-01 OPEN. S09 NO_GO. Mainnet not authorized.
