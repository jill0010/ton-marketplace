# S08-F03-01 — Historical Vault c5 / OutMessage Template Binding

**Status:** Historical c5 preimage and Tolk pre-send template hash binding VERIFIED on testnet; wider S08-F03-01 remains OPEN pending independent remaining phase gates. S09 NO-GO. No signing, no broadcasting.

## Verified historical evidence

- Actual Vault refund transaction: `1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6`, in a pinned, Masterchain-linked shard block `106856247`.
- Official Acton `retrace --net testnet` returned `State Hash OK: Yes` for both Vault activation and refund.
- Actual VM final `c5` OutList root: `793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683`; matches transaction `action_list_hash` byte-for-byte.
- Exactly one successful SENDRAWMSG action, send mode 1, to buyer `0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d`, amount `200000000` nanoTON; expected refund body matches.
- Inner `MessageRelaxed` cell hash: `f08b105a0489a8a604918f0dc05db74d879685cd389024683cabc810c85b5a9c`.
- Vault stored pre-send template hash: `6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee`.

## Root cause and cryptographic resolution

The historical Vault source creates the refund message, then saves `refundMessage.toCell().hash()`, then executes `refundMessage.send(SEND_MODE_PAY_FEES_SEPARATELY)` (see `contracts/marketplace/contracts/ReserveVaultV3.tolk`).

**Acton/Tolk v1.2.0 and v1.2.1** standard libraries define:

```tolk
struct OutMessage {
    messageCell: cell
}
fun OutMessage.send(self, sendMode: int): void asm "SENDRAWMSG"
```

A `cell` field in the serialized `OutMessage` struct is stored as a reference. Thus:

```js
const outgoingMessageCell = actualC5SendActionMessageCell;
const outMessageToCell = beginCell().storeRef(outgoingMessageCell).endCell();
```

The result `outMessageToCell.hash()` from the **actual recovered and authenticated** c5 message is:

`6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee`

This is exactly the historical Vault's stored pre-send template hash. Directly comparing the inner `MessageRelaxed` hash to the stored wrapper hash was the error in the earlier verifier, **not an on-chain discrepancy**.

The strict verifier `v3-testnet-action-preimage-proof.mjs` now validates authenticated c5, exact one send action, mode, beneficiary, amount, body, and this OutMessage wrapper commitment. Regression tests reject raw inner hashes and alternate wrappers as substitutes. The CI `s08-f03-order1-authenticated-c5.yml` requires the validated wrapper relationship and keeps `maySign=false` and `mayBroadcast=false`.

## Source and test evidence

- Historical official Acton replay: https://github.com/jill0010/ton-marketplace/actions/runs/46930913212
- Initial confirmed wrapper hash on archived c5: https://github.com/jill0010/ton-marketplace/actions/runs/46933431543
- Read-only authenticated c5 strict validator and ongoing CI: https://github.com/jill0010/ton-marketplace/actions/workflows/s08-f03-order1-authenticated-c5.yml
- Acton v1.2.1 stdlib: https://github.com/ton-blockchain/acton/blob/v1.2.1/crates/tolk-compiler/assets/tolk-stdlib/common.tolk
- Acton v1.2.0 stdlib: https://github.com/ton-blockchain/acton/blob/v1.2.0/crates/tolk-compiler/assets/tolk-stdlib/common.tolk

## Remaining S08 release constraints

This finding resolves the **specific historical c5 / pre-send template hash mismatch**. It does **not** establish external 3/3 signer policy, production authorization, or release readiness; nor does it override the owner's requirement for autonomous 24/7 settlement without human co-signing. Preserve the original S01-S10 roadmap, do not repeat already accepted testnet transfers, and do not enable signing or broadcasts on either network as a side effect of this evidence-only change.
