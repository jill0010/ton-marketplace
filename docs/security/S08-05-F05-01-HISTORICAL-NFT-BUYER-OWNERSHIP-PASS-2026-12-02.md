# S08-F05-01 — Authenticated historical NFT buyer ownership (scoped PASS)

Date: 2026-12-02 (Singapore)
Branch: `feature/reserve-refund-v3-audit`
Status: **PASS for one historical testnet fixture NFT / buyer at a pinned historical Masterchain and shard.** Not a universal or Mainnet NFT finality certification.

## Immutable source and run evidence

- Historic Lite Client read-only proof job [#46731727670](https://github.com/jill0010/ton-marketplace/actions/runs/46731727670) archived the fully authenticated historical NFT account transcript (artifact `15532803634`), but native `runmethod` failed with TVM 9.
- Independent library availability job [#46732197585](https://github.com/jill0010/ton-marketplace/actions/runs/46732197585) **success**: reference code hash `30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251`; TON Center testnet API returned **FOUND** for library `91d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2` (artifact `15532319014`). Library absence is therefore not an established current root cause.
- Independent current-state getter diagnostic [#46732377733](https://github.com/jill0010/ton-marketplace/actions/runs/46732377733) **success**: TON Center testnet API v2 `runGetMethod` returned `exit_code=0` and an NFT owner cell. **RPC success alone is not historical proof** (artifact `15533531821`).
- Historical join verifier [`585cec8`](https://github.com/jill0010/ton-marketplace/commit/585cec8e0acf39bcfb2aa476019836a88233e500) was hardened with code-provenance check [`a5fb821`](https://github.com/jill0010/ton-marketplace/commit/a5fb821edcfccda5cd14aa8b4f1fa2d64ff93c45) and 267-bit BOC top-up normalization [`ba1769c`](https://github.com/jill0010/ton-marketplace/commit/ba1769ce3cb1308454f0b73110186b5219994d31).
- Workflow [`8823f05`](https://github.com/jill0010/ton-marketplace/commit/8823f0504263cfc6b342b3bb178cb6dc4d41f06f).
- **Final successful Actions [#46733033341](https://github.com/jill0010/ton-marketplace/actions/runs/46733033341)**, first attempt at that commit. All steps passed, including exact checkpoint→Masterchain→shard and NFT account proof, current code hash, independent getter decoding, exact historical owner-cell match and expected-buyer equality.
- Final artifact: [`f05-01-historical-nft-owner-attested` ID `15533816931`](https://github.com/jill0010/ton-marketplace/actions/runs/46733033341/artifacts/15533816931), 10,989 bytes.

## Verified historical NFT state

- Network: TON Testnet, `networkGlobalId=-3`.
- NFT Item: `0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764`.
- Historical Masterchain block: `(-1,8000000000000000,98360221):908E908A0218998E8DDD01611983A72F83AB8992D365B38EA59166BD24206E6A:CA3B556E163355DCE7BD3B2C58631F6704BF3BCBC01798E77692C8487062AF5B`.
- Historical shard: `(0,8000000000000000,103540951):8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3:A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E`.
- NFT code on historical account: exotic library reference `91d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2`. Verified code cell hash `30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251`.
- Independent current account code hash matches the same historical code hash, making the getter decoder compatible with the pinned historical code.
- Owner Cell from authenticated historical account data (267 **meaningful** bits, normalizing BOC top-up): `80024883c2e35a6f9a9f834f3fd3eb4e9139238604897b6d9f3fd2599e852047cd8`.
- Expected order buyer: `0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c`.
- Independently decoded historical owner: **exactly the same buyer address**.
- Run flags: `historicalOwnerCellExactMatch=true`, `historicalBuyerOwnershipVerified=true`, `currentCodeHashMatchesHistorical=true`, `historicalNftAccountProofRequired=true`.

## Correct interpretation / residual boundaries

The trusted historical account state establishes the owner Cell **at this pinned historical block**; the separately successful TON Center current-state getter supplies implementation-specific decoding semantics, not substitute historical authenticity. The precise historical and current NFT code hashes match. This explains why a standalone Lite Client `runmethod` failure is not automatically evidence of failed ownership; that client produced `error 9` while the independent API succeeded. The precise cause of the Lite Client execution disagreement remains undetermined, and no getter error was bypassed in the successful history-anchored owner verification.

This is a **synthetic/fixture testnet NFT** with Fragment library-reference format. It does **not** prove official Telegram collectible mainnet compatibility, every future item transfer, transfer-message-level inclusion, or escrow callback semantics for every allowlisted NFT implementation.

The signed output explicitly retains `fullNftTransferMessageProven:false`, `globalNftDeliveryPolicyApproved:false`, `maySign:false`, `mainnetApproved:false`. This is an **F05-01 historical ownership subcase PASS**, not an S08/F05 overall release.

Do not repeat this successful historical owner check without a concrete new evidence gap. Remaining risks include official-item provenance/transfer semantics for release, independent 3/3 signer operational approval (F03-01), final code/source freeze and signoff. **S09 remains NO_GO**.

No wallet signature, NFT transfer, funded purchase, deployment or Mainnet transaction was executed.
