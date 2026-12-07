# Single-approval listing candidate (not a mainnet release)

The deployed V3 contracts have no code-upgrade message. The production sources and addresses are unchanged. This candidate is built in a separate temporary directory by `scripts/prepare-single-approval-candidate.mjs`; the existing Contracts CI runs an isolated Acton emulator test using a real Fragment gift item code and library fixture. No live network or signing is needed.

## Protocol
One TEP-62 transfer sends the NFT to the candidate escrow, with ref payload `0x71b00400` followed by collection address, uint256 index, uint8 kind and coins price. The NFT's authenticated ownership notification proves the seller and the collection/index-derived item address. Escrow persists a pending record (status 7), reserves the NFT, and sends RegisterSingleApprovalV4. Marketplace allocates its own product/query IDs and persists status 1. BindSingleApprovalV4 binds the receipt, Escrow persists status 1 and sends the existing deposit callback. Only that correlated callback activates the product (status 2). RetrySingleApprovalV4 can retry an exact pending registration/callback without a second NFT transfer; the existing market receipt is idempotent.

Candidate opcodes:
| Opcode | Message |
|---|---|
| 0x71b00400 | SingleApprovalPayloadV4 |
| 0x71b00401 | RegisterSingleApprovalV4 |
| 0x71b00402 | BindSingleApprovalV4 |
| 0x71b00403 | RetrySingleApprovalV4 |

The generated candidate deliberately disables legacy PublishProductV2 and CreateEscrowV2. Existing V3 purchase/settlement/refund handlers are retained, not yet requalified on the candidate. The temporary workspace has a different collection storage schema and different code hashes. Test forwarding amount is 0.25 TON; 0.4 TON is attached to the fixture transfer. Neither is a production fee decision.

## Release blockers
The initial candidate tests one real gift transfer, exact sender derivation, rejection of unauthorized registration, and idempotent duplicate receipt. It is not a complete production release. Malformed or underfunded NFT ownership notifications, stale registration rejection and failed-return custody recovery must be handled and tested before any real NFT enters this candidate. Validate official username and number transfers, concurrent listings, message bounces/retries, refund/delist, purchases and end-to-end reserve settlement; verify gas and return of unused funds. Add a separate testnet deployment and frontend/backend ABI adaptation only after emulator tests pass. No migration or redeployment of existing V3 escrow holdings is authorized by this build.
