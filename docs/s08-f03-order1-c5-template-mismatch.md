# S08-F03-01 — Historical Vault c5 and stored template mismatch

**Status:** S08-F03-01 OPEN; S09 NO-GO. TESTNET ONLY. No signing or broadcasts.

## Historical evidence established

- Vault dispatch transaction `1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6` in archived, MC-linked shard block `106856247`.
- Official Acton `retrace --net testnet` returned `State Hash OK: Yes` for both creation and refund.
- The **actual** VM `final c5` BOC from the refund retrace has root hash `793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683`, identical to the dispatch transaction `action_list_hash`.
- Exactly one send action, send mode 1; beneficiary `0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d`, value `200000000` nanoTON and expected refund body hash all match.
- However, the sent action's `MessageRelaxed` cell hash is `f08b105a0489a8a604918f0dc05db74d879685cd389024683cabc810c85b5a9c`, **not** the stored pre-send template `6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee`.

## Encoding-only candidates checked

- Canonical `MessageRelaxed`: `f08b105a0489a8a604918f0dc05db74d879685cd389024683cabc810c85b5a9c`.
- `MessageRelaxed` with forced reference body: `b602817a521df8a60e190a4418d2b4535f85f1649ef123879a0b6d1a6c0d6dc1`.
- None equals the stored template. Source-address empty/undefined variants also did not match.

The current Vault source around `contracts/marketplace/contracts/ReserveVaultV3.tolk` lines 134–148 stores `refundMessage.toCell().hash()` into `operation.dispatchMessageHash` and subsequently calls `refundMessage.send(SEND_MODE_PAY_FEES_SEPARATELY)`. These are distinct observations: **do not equate stored hash to the c5 action message without reconstructing the exact historical `toCell()` serialization**.

## Required next evidence

1. Decode the exact historical deployed code hash `1f2851e1d85df82c10dc6a7f35f6c21196c8d40ff76e28ec376aa7db8d7c6c75` against the version that produced the transaction.
2. Inspect and, if possible, deterministically reconstruct the historical `refundMessage.toCell()` pre-send template using the actual contract, message fields and serialization semantics.
3. Match this reconstructed template to `6fdcf6a6...`; establish its cryptographic relation to the attested `c5` send action through the same historical computation or a documented, independently validated transformation.
4. Require independently verified transaction finality, signer policy, and any additional S08-F03-01 gates before advancing. Do not equate successful c5 recovery with authorization to sign.

**Never rewrite an archived transaction, its c5 evidence or its hashes to make tests pass.** Existing signer gates remain fail-closed (`maySign: false`, `mayBroadcast: false`).

## Evidence

- Acton historical replay: https://github.com/jill0010/ton-marketplace/actions/runs/46930913212
- Exact c5 extraction and MC-linked transaction verification: https://github.com/jill0010/ton-marketplace/actions/runs/46931552912
- Canonical MessageRelaxed comparison: https://github.com/jill0010/ton-marketplace/actions/runs/46932301691
- Encoding layout diagnostic: https://github.com/jill0010/ton-marketplace/actions/runs/46932476852
