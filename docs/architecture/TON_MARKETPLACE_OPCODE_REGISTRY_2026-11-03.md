# TON Marketplace Contract Opcode Registry

Date: 2026-11-03
Status: V2 protocol registry; purchase and settlement handlers are being integrated and remain gated on emulator and testnet verification.

This registry is the canonical opcode allocation record for contract messages in this repository. Any new Tolk message with an explicit 32-bit opcode must be added here and checked against this table before code generation or wrapper updates.

## Existing V1 and standard TEP-62 messages

| Opcode | Message | Status |
|---|---|---|
| `0x2ce05111` | `ChangeOwner` | Existing |
| `0x71a00001` | `CreateEscrow` | Existing V1 |
| `0x71a00002` | `SetCollectionStatus` | Existing V1 |
| `0x71a00003` | `EscrowDeposited` | Existing V1 |
| `0x71a00004` | `SetEscrowAddress` | Existing V1 |
| `0x71a00005` | `PublishProduct` | Existing V1 |
| `0x71a00006` | `RequestRefund` | Existing V1 |
| `0x71a00007` | `EscrowRefunded` | Existing V1 |
| `0x71a00008` | `EscrowRefundAck` | Existing V1 |
| `0x71a00009` | `RetryRefundCallback` | Existing V1 |
| `0x71a0000A` | `SetCollectionItemCode` | Existing V1 |
| `0x71a0000B` | `SetEscrowPaused` | Existing V1 |
| `0x71a0000C` | `EscrowDepositAck` | Existing V1 |
| `0x71a0000D` | `RetryDepositCallback` | Existing V1 |
| `0x71a0000E` | `RetryCreateEscrow` | Existing V1 |
| `0x5fcc3d14` | `NftTransfer` | TEP-62 |
| `0xd53276db` | `NftExcesses` | TEP-62 |
| `0x05138d91` | `NftOwnershipAssigned` | TEP-62 |
| `0x299a3e15` | `DeployMockNFTItemV3` | Testnet-only synthetic TEP-62 fixture deployment |
| `0x7f000001` | `SetRejectReturn` | Test-only RejectingNFTItem fixture |
| `0x7f000002` | `SetRejectCallbackV2` | Test-only RejectingMarketplaceCallback fixture |
| `0x7f000003` | `StartTestEscrowV2` | Test-only RejectingMarketplaceCallback fixture |
| `0x7f000004` | `StartTestReleaseV2` | Test-only RejectingMarketplaceCallback fixture |
| `0x7f000005` | `SetTestEscrowAddressV2` | Test-only RejectingMarketplaceCallback fixture |

## Marketplace V2 listing messages

| Opcode | Message | Direction | Status |
|---|---|---|---|
| `0x71b0000A` | `PublishProductV2` | Seller → MarketplaceV2 | Implemented (listing only) |
| `0x71b0000B` | `SetMarketplaceV2Escrow` | Owner → MarketplaceV2 | Implemented (configuration) |
| `0x71b0000C` | `SetCollectionStatusV2` | Owner → NFTEscrowV2 | Implemented (V2 collection policy) |
| `0x71b0000D` | `SetCollectionItemCodeV2` | Owner → NFTEscrowV2 | Implemented (official Gift Item Code only) |
| `0x71b00012` | `CancelProductV2` | Seller or owner → MarketplaceV2 | Implemented (seller NFT return request) |
| `0x71b00013` | `EscrowReleaseFailedV2` | NFTEscrowV2 → MarketplaceV2 | Implemented in Escrow (durable failure callback) |
| `0x71b00014` | `EscrowReleaseFailureAckV2` | MarketplaceV2 → NFTEscrowV2 | Implemented in Escrow (exact callback ACK) |
| `0x71b00015` | `RetryReleaseFailureCallbackV2` | Operator → NFTEscrowV2 | Implemented in Escrow (owner retry) |

## Existing Marketplace V2 escrow messages

These opcodes are already implemented and must not be reassigned.

| Opcode | Message | Direction |
|---|---|---|
| `0x71b00001` | `CreateEscrowV2` | MarketplaceV2 → NFTEscrowV2 |
| `0x71b00002` | `ReleaseEscrowV2` | MarketplaceV2 → NFTEscrowV2 |
| `0x71b00003` | `EscrowReleasedV2` | NFTEscrowV2 → MarketplaceV2 |
| `0x71b00004` | `EscrowDepositedV2` | NFTEscrowV2 → MarketplaceV2 |
| `0x71b00005` | `EscrowDepositAckV2` | MarketplaceV2 → NFTEscrowV2 |
| `0x71b00006` | `RetryDepositCallbackV2` | Operator → NFTEscrowV2 |
| `0x71b00008` | `EscrowReleaseAckV2` | MarketplaceV2 → NFTEscrowV2 |
| `0x71b00009` | `RetryReleaseCallbackV2` | Operator → NFTEscrowV2 |

`0x71b00007` is currently unassigned. It is intentionally left unused; do not backfill it without a registry review.

## Reserved purchase and settlement messages

`PayoutSettledV2` is not part of the default arbitrary-wallet payout model; the beneficiary wallet does not automatically send an acknowledgement. `DispatchPayoutV2` remains reserved; bounced payouts are retried with `RetryPayoutV2`.

| Opcode | Message | Direction | Status |
|---|---|---|---|
| `0x71b00100` | `BuyProductV2` | Buyer → MarketplaceV2 | Implemented in source; CI verification pending |
| `0x71b00101` | `SellerPayoutV2` | MarketplaceV2 → Seller | Implemented in source; bounce-correlated |
| `0x71b00102` | `PlatformPayoutV2` | MarketplaceV2 → Treasury | Implemented in source; bounce-correlated |
| `0x71b00103` | `RetryPayoutV2` | Permissionless caller → MarketplaceV2 | Implemented in source; bounced liability only |
| `0x71b00104` | `BuyerRefundV2` | MarketplaceV2 → Buyer | Implemented in source; bounce-correlated |
| `0x71b00105` | `PayoutSettledV2` | Beneficiary → MarketplaceV2 | Reserved |
| `0x71b00106` | `DispatchPayoutV2` | Permissionless caller → MarketplaceV2 | Reserved; retry uses `RetryPayoutV2` |
| `0x71b00107` | `SetMarketplaceV2Treasury` | Owner → MarketplaceV2 | Implemented (one-time immutable configuration) |

## Allocation rules

1. Never change an opcode already present in a deployed or previously tested ABI as part of a documentation-only allocation.
2. Do not assign one opcode to two message structs, even if they are consumed by different contracts. Shared Tolk modules and wrappers make collisions particularly dangerous.
3. Keep V1 (`0x71a...`) and V2 (`0x71b...`) namespaces separate.
4. Reserved entries are not implemented entrypoints and do not authorize fund acceptance.
5. Before implementing a reserved message, scan every contract source, shared type module, generated wrapper, test fixture, and deployment artifact for duplicate numeric opcodes; update this registry in the same change.
6. Any ABI/storage change to the isolated V2 contracts requires fresh deployment addresses. Never deserialize an old storage cell under a changed layout.
7. Query IDs and business order IDs are separate identifiers. Opcode uniqueness does not replace message-level sender, state, amount, and query authentication.

## Audit note

The source scan of `contracts/marketplace/contracts/types.tolk` found the provisional purchase-design collision: `0x71b00001` is already `CreateEscrowV2`. The design table previously proposed the same opcode for `BuyProductV2`. The purchase design has been corrected to use `0x71b00100` and the settlement family above. No existing contract ABI was changed by this registry update.


## V2 seller refund messages

These messages are implemented in NFTEscrowV2. MarketplaceV2 does not yet expose seller cancellation or send these messages, so the refund path is not reachable through the current MarketplaceV2 contract.

| Opcode | Message | Direction | Status |
|---|---|---|---|
| `0x71b0000E` | `RefundEscrowV2` | MarketplaceV2 → NFTEscrowV2 | Implemented in Escrow |
| `0x71b0000F` | `EscrowRefundedV2` | NFTEscrowV2 → MarketplaceV2 | Implemented in Escrow |
| `0x71b00010` | `EscrowRefundAckV2` | MarketplaceV2 → NFTEscrowV2 | Implemented in Escrow |
| `0x71b00011` | `RetryRefundCallbackV2` | Operator → NFTEscrowV2 | Implemented in Escrow |

## V2 official collection provenance policy

- `NFTEscrowV2` now has isolated collection status and Item Code storage.
- The owner can register collection status (1 active, 2 paused, 3 revoked) and configure an Item Code only for a registered non-active collection.
- Only Gift kind (`3`) and the two official Fragment Item Code hashes already enforced by V1 are accepted.
- Before allocating an escrow record, V2 derives the expected Item address from `itemIndex:uint256 + collection`, the configured Item Code, the Fragment Gift initial data layout, and workchain 0; the derived address must exactly equal the requested NFT Item.
- `CreateEscrowV2` now includes collection, item index, and kind. This is an ABI/storage-breaking change for the not-yet-deployed V2 contracts; use fresh V2 addresses.
- Positive end-to-end official Item deployment/TEP-62 transfer and adversarial notification tests now pass in emulator CI. Contracts workflow #282 on commit `a122ed2`: success — opcode registry check (35 declarations, no collisions), build, 99 tests in 12 files, linter, and formatter. This is emulator/source verification only; it is not a live testnet rehearsal and does not approve public listings.


## V2 purchase schema checkpoint

The shared type module now includes serialization-only V2 order snapshot and independent payout-liability structs. No new opcode was allocated, no generated purchase wrapper was introduced, and MarketplaceV2 does not yet accept buyer funds. Contracts workflow #297 passed with 35 declarations, no opcode collisions, build, 100 tests in 12 files, linter, and formatter.


## V2 seller refund lifecycle checkpoint

NFTEscrowV2 now supports seller-directed NFT refund from a deposited record, RichBounce restoration to Deposited, authenticated NFT Item excesses confirmation, durable callback, owner retry, and exact Marketplace ACK cleanup. This is the Escrow half only: MarketplaceV2 seller cancellation/callback handling is not yet implemented, so no user-facing V2 cancel/refund action is available. The refund messages do not accept buyer funds.


Latest Contracts workflow #322 passed on `cbc1306c0ba70dd3577b069a1bceeb3d76a8fb1c`: 39 declarations with no opcode collisions, build, 100 tests in 12 files, linter, formatter. V2 refund opcodes are implemented in NFTEscrowV2 only; MarketplaceV2 seller cancellation/callback handling is still pending.

## Experimental single-order reserve vault (not deployed)

These messages belong to a standalone owner-attested prototype, not Marketplace V2.

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730101` | `FundTestReserve` | Immutable funding source deposits reserve and separate operational funding |
| `0x72730102` | `ReviewTestReserve` | Owner attests terminal state and reviewed attributed costs |
| `0x72730103` | `RetryTestReserve` | Owner attests returned funds evidence before retry |
| `0x72730104` | `ConfirmTestReserveReceipt` | Owner records independently reviewed recipient credit evidence |
| `0x72730105` | `TestReserveBuyerPayment` | Exact immutable buyer payment, order and attempt correlation |

Owner attestations are trusted review, not independently verified on-chain proofs.

## Experimental reserve allocation callbacks (not deployed)

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730106` | `TestReserveFunded` | Vault confirms order/payment funding to its immutable funding source |
| `0x72730107` | `RetryTestReserveFundingAck` | Owner retries funding ACK while reserve remains unreviewed |
| `0x72730201` | `AllocateTestReserve` | Configured emulated marketplace requests one immutable per-order vault |

These are prototype messages and do not add an entrypoint to deployed Marketplace V2.

## Experimental V3 purchase funding gate (not deployed)

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730202` | `TestReserveAllocationConfirmed` | Coordinator forwards verified funding acknowledgement to experimental marketplace |
| `0x72730301` | `SetTestReserveCoordinator` | One-time owner binding of experimental purchase coordinator |

V3 uses a fresh storage schema and shares existing purchase/delivery wire messages for its emulator fixtures. This is not an upgrade to V2.

## Experimental V3 allocation failure compensation (not deployed)

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730203` | `TestReserveAllocationFailed` | Returns exactly 0.2 TON principal to V3 and starts NFT-return-before-buyer-refund compensation |

The experimental failure path subsidizes processing fees; it is not final scheme-C fee reconciliation.

## V3 settlement attestation verifier (not deployed)

These opcodes belong to the isolated Ed25519 quorum verifier component. The verifier authenticates a domain-separated statement signed by configured validators; it does not independently prove transaction inclusion or masterchain finality. Validator attestations must be based on independently checked finalized TON evidence.

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730401` | `VerifySettlementAttestationV3` | Vault submits canonical settlement statement and validator signatures |
| `0x72730402` | `SettlementAttestationVerifiedV3` | Verifier returns quorum-authenticated settlement fields to the submitting vault |
| `0x72730403` | `AcknowledgeSettlementAttestationV3` | Owner records callback handling acknowledgement; does not authorize a payout |

The verifier is a separately registered contract and is not yet integrated into a production reserve vault or Marketplace V3. No Mainnet deployment or fund acceptance is authorized.

## Production Marketplace V3 reserve settlement (Testnet candidate; not yet deployed)

The production V3 contracts use a separate opcode family from the experimental prototype. These messages are not part of Marketplace V2 and must not be sent to V2 addresses.

| Opcode | Message | Direction / Purpose |
|---|---|---|
| `0x72730501` | `FundReserveV3` | Coordinator → per-order ReserveVaultV3; exact order/payment funding |
| `0x72730502` | `DispatchReserveRefundV3` | MarketplaceReserveV3 → order vault; dispatch reserve principal to buyer |
| `0x72730503` | `SubmitReserveAttestationV3` | Marketplace/owner → order vault; submit canonical signed settlement statement |
| `0x72730504` | `TopUpReserveV3` | Coordinator/owner → order vault; exact order-local principal shortfall |
| `0x72730505` | `ReserveFundedV3` | Vault → coordinator; authenticated funding ACK |
| `0x72730506` | `ReserveRefundDispatchedV3` | Vault → buyer; reserve refund transfer with operation/query IDs |
| `0x72730507` | `RetryReserveRefundV3` | Marketplace/owner → order vault; one bounded retry after verified return and exact top-up |
| `0x50400101` | `S04P001EnableReceipt` | S04-P001 Testnet-only recipient owner → recipient; enable acceptance after first failed refund |
| `0x50400102` | `S04P001BindVault` | S04-P001 Testnet-only recipient owner → recipient; immutable first Vault binding |
| `0x53050001` | `S05PeppermintMint` | S05 testnet-only Collection owner → Collection; deploy Peppermint NFT Item with real Collection sender |
| `0x72730601` | `AllocateReserveV3` | MarketplaceReserveV3 → coordinator; allocate immutable per-order vault |
| `0x72730602` | `ReserveAllocationConfirmedV3` | Coordinator → marketplace; exact vault funding confirmation |
| `0x72730603` | `ReserveAllocationFailedV3` | Coordinator → marketplace; failed funding compensation after original allocation bounce |
| `0x72730604` | `RetryReserveAllocationAckV3` | Owner → coordinator; replay already-confirmed funding ACK |
| `0x72730701` | `SetReserveCoordinatorV3` | Owner → MarketplaceReserveV3; one-time coordinator binding |
| `0x72730702` | `RecoverDirectReserveDeficitV3` | Owner → MarketplaceReserveV3; fresh order-bound principal backstop after authenticated deficient allocation bounce, requiring NFT seller return before buyer refund |

The production vault stores identity, accounting and operation state in separate referenced cells to respect TVM cell bit limits. A bounced buyer refund does not restore available principal; only a matching 2-of-3 verifier callback can transition in-flight principal to returned/available. This is a Testnet candidate implementation, not a deployment approval. The production coordinator and marketplace still require full adversarial integration tests, testnet deployment, real NFT custody traces, and independent review.

## Experimental funding confirmation recovery

| Opcode | Message | Purpose |
|---|---|---|
| `0x72730204` | `RetryTestReserveAllocationAck` | Owner-funded replay of an already confirmed funding callback; no new reserve transfer |

Requires confirmed funding status and at least 0.01 TON newly attached operational funding. Only the original order, payment commitment and vault are sent. It cannot retry failed principal-return messages or recover deployed V2 funds.

## Independent off-chain channel escrow candidate

| Opcode | Message | Purpose |
|---|---|---|
| `0x43480101` | `FundChannelEscrow` | Bound buyer exact order funding |
| `0x43480102` | `ResolveChannelEscrow` | Three-signature terminal decision |
| `0x43480103` | `ChannelEscrowPayout` | Bound terminal dispatch |
| `0x43480201` | `FundChannelEscrowV2` | V2 exact buyer order funding |
| `0x43480202` | `ResolveChannelEscrowV2` | V2 three-signature terminal decision |
| `0x43480203` | `ChannelEscrowV2Payout` | V2 bound terminal dispatch |

## Independent NFT auction candidate (not deployed)

| Opcode | Message | Purpose |
|---|---|---|
| `0x41554301` | `AuctionSetPaused` | Manager pause |
| `0x41554302` | `AuctionPlaceBid` | Exact bid or buy now |
| `0x41554303` | `AuctionFinalize` | Trigger NFT transfer |
| `0x41554304` | `AuctionCancel` | Seller return before bids |
| `0x41554305` | `AuctionDispatchRefund` | Dispatch prior bid refund |
| `0x41554306` | `AuctionRefundPayment` | Correlated refund |
| `0x41554307` | `AuctionResolve` | Quorum settlement decision |
| `0x41554308` | `AuctionSettlementPayment` | Correlated settlement leg |

## Independent off-chain asset first-payment admission (emulator-only candidate)

| Opcode | Message | Purpose |
|---|---|---|
| `0x43410101` | `PublishChannelAdmissionV1` | Three-validator signed asset listing terms and monotonically increasing epoch; no deployment authorization |
| `0x43410102` | `FundChannelAdmissionV1` | Bound buyer exact-value signed quote; first valid payment wins, subsequent valid-format nonwinner payments separately accounted; no refund or payout release |

These messages belong only to the isolated ChannelAdmissionV1 candidate, not either existing ChannelEscrow ABI. No Testnet or Mainnet deployment or fund acceptance is authorized. A canonical asset registry, refund safety, settlement and finality review remain release prerequisites.

## Off-chain rejected payment refund candidate (emulator only)

| Opcode | Message | Purpose |
|---|---|---|
| `0x43410103` | `ResolveChannelRejectedPaymentV1` | Three-validator exact receipt/attempt dispatch or independently attested credit; never releases winner principal |
| `0x43410104` | `ChannelRejectedRefundV1` | Exact original-payer rejected payment refund with correlated receipt and attempt |

## Emulator-only admission rejection recipient

| Opcode | Message | Purpose |
|---|---|---|
| `0x4341f101` | `AdmissionFixtureFund` | Test controller sends synthetic payer funding through fixture |
| `0x4341f102` | `AdmissionFixtureEnable` | Test controller enables acceptance of simulated refunds |

Never deploy the fixture to a real network.
