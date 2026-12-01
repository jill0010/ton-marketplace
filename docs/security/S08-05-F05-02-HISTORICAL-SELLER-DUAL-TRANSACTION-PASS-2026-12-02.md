# S08-F05-02 — Historical seller dual-transaction payout acceptance

Date: 2026-12-02
Repository: `jill0010/ton-marketplace`
Branch: `feature/reserve-refund-v3-audit`

## GitHub Actions evidence

- Source script: [4d2067e46510996d971404e4409a56a1dcd08f0f](https://github.com/jill0010/ton-marketplace/commit/4d2067e46510996d971404e4409a56a1dcd08f0f)
- Workflow: [7c052be653f113dd8dcacddc734ae85783448a78](https://github.com/jill0010/ton-marketplace/commit/7c052be653f113dd8dcacddc734ae85783448a78)
- [Actions #46729392547](https://github.com/jill0010/ton-marketplace/actions/runs/46729392547): completed **success**, run attempt 1, all verification steps passed, including archived Masterchain/shard authentication, seller and Marketplace account proof, and exact transaction messages.
- Artifact: `f05-02-seller-dual-transaction` ID `15530898879` (55,484 bytes), [download](https://github.com/jill0010/ton-marketplace/actions/runs/46729392547/artifacts/15530898879).

## Verified exact on-chain testnet identities

- Historical masterchain anchor: seqno `98360221`.
- Historical shard block: seqno `103540951` (the same shard block contains both transactions); root `8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3`; file hash `A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E`.
- Marketplace sender: `0:a3a7194073aeda7c696b0b6ec219b6734318ce83c304e36511485c98dda10be6`.
- Seller recipient: `0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d`.
- Sender LT: `110150573000020`, transaction hash: `78d90c1af02b1bfceccf1e254e89906fb89f533b955064e14fd3ce9fd3c706e1`.
- Recipient LT: `110150573000022`, transaction hash: `b22afc60b9e3b529cfd2e64b73366166dcb04b0a79329f7d71fbe206a2ef9b64`.
- Sender outbound and recipient inbound original wire message hash: `0ee95cbd8ae735cb5e2c18b42cf85eb6115ec4e7054a641d9cde1ca1f3d3363f`.
- Message body hash: `72740140cca5d9708d2d5574308b1afddaafdecefb23086e6f92d08cef5fec5a`.
- Message value and actual seller credit: `9700000` nanoTON = `0.0097` TON.

## Verified flags and scope

From the GitHub job log: `senderActionSuccess:true`, `recipientExecutionSuccess:true`, `recipientCreditVerified:true`, `exactFullWireMessageVerified:true`, `sourceAndRecipientTransactionIncludedInBlock:true`, `shardAndAccountsMustBeAuthenticatedSeparately:true`.

**PASS** for this historical same-shard Marketplace-to-seller payout: both genuine transaction cells are found in the authenticated testnet block; the exact outbound/inbound message is matched; recipient Credit Phase confirms 0.0097 TON.

The script intentionally returns `payoutFinal:false` and `maySign:false`; therefore this evidence **does not** itself constitute a release authorization, generic payout-finality service, independently operated signer approval, or evidence for every future order. The helper also requires separate Masterchain authentication, performed by this workflow.

Do not repeat the historical seller transfer verification without a concrete new finding.

## Remaining S08 gates

- **F05-01 OPEN:** independently authenticate actual buyer NFT owner and verified NFT Item code/transfer result, rather than relying exclusively on contract callbacks or emulator tests.
- **F03-01 OPEN:** final accountable signer custody and independent review/approval records, despite prior 3/3 cryptographic and owner-declaration evidence.
- Release candidate hash/source freeze and security signoff are separate gates; **S09 mainnet remains NO_GO**.

No chain transactions, wallet signatures, or contract redeployment took place in this verification.
