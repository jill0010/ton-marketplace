# S08-05 F03-01 — Order 1 TESTNET settlement statement binding BLOCKED (2026-12-02)

**Disposition:** OPEN / S09 NO_GO. No signing, wallet send, state mutation or mainnet transaction authorized.

## Evidence
- Unsigned candidate generator commit [f23fc1e](https://github.com/jill0010/ton-marketplace/commit/f23fc1e6edc86fe686e1a5459e3b1607a722d3af) passed the codec and inspection check in the read-only [Actions 46797043274](https://github.com/jill0010/ton-marketplace/actions/runs/46797043274).
- Live getter gate in the same run failed **specifically** on `dispatchMessageHash`. All other eight getter checks returned expected values: status=2, principal=200000000, available=0, inFlight=200000000, paid=0, operationId=1, queryId=1.
- `reserveVaultDispatchMessageHashV3()` returned **`6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee`**.
- The actual outgoing-and-incoming 0.2 TON refund **full message Cell hash**, already authenticated in the raw shard and finality proof, is **`0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79`**.
- The message **body** Cell hash is distinct: `d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413`.
- `ReserveVaultV3.tolk` assigns `operation.dispatchMessageHash = refundMessage.toCell().hash()` just before `refundMessage.send(SEND_MODE_PAY_FEES_SEPARATELY)` and later requires `statementDispatch.messageHash == operation.dispatchMessageHash` when accepting a statement. The current offline statement uses the actual outbound message hash instead. **They cannot be treated as identical.**
- We have not cryptographically shown why the pre-send cell hash differs from the finalized outbound message hash (message serialization / sender/value handling is a hypothesis, not a verified root cause).

## Required resolution before acceptance
1. Distinguish the cell committed in Vault storage from the finalized outbound message cell and verify the exact meaning and trust binding of each, using existing receipts and compiler/runtime semantics. Never replace the actual authenticated full-message hash with the stored hash and call it an on-chain message proof.
2. Resolve the schema/contract binding in a **testnet-only candidate** if needed, with focused tests. Existing deployed code is immutable and cannot be fixed by changing the off-chain signer payload alone; do not repeat a funded purchase.
3. Keep all three signatures, owner approval, independent custody review, and settlement callbacks disabled pending a proven correct binding and independent review. This remains a 3/3 acceptance scenario and does not establish the user's desired unattended marketplace settlement architecture.

## Preserved passing evidence
Order 1 buyer's 0.2 TON refund and its authenticated Masterchain proof remain PASS, based on Actions 46788771529 and 46795110195. This new failure concerns *statement binding*, not whether the buyer received the refund.
