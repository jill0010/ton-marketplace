# S08-F05-02: authenticated historical same-shard refund — acceptance evidence

Date: 2026-12-02
Repository: `jill0010/ton-marketplace`
Branch: `feature/reserve-refund-v3-audit`
Source SHA: `55695c0e347b5df0d60282d830cf57b297e5c4d9`

## Verified GitHub Actions record

- [S08 F05-02 Historical Refund Dual Account Proof — run 46720841745](https://github.com/jill0010/ton-marketplace/actions/runs/46720841745)
- Event: push; first attempt; all job steps succeeded.
- Evidence artifact: `f05-02-historical-refund-proof`; artifact ID `15526033425`; size 46,177 bytes.
- Official Lite Client pinned checksum is checked in the workflow, and the same exact historical MC/shard identity and both accounts are verified. Existing historical Masterchain checkpoint-to-source proof is referenced by the workflow (F03-03a #46556234701).

## Exact transaction and message result

- Masterchain historical target: seqno `98360221`.
- Shard block seqno: `103540951`; same block used for both transaction cells.
- Refund sender (Vault): `0:853eb6d980aa0f8199410a6583c568327c725d4b5f3eaef904f8f92bce509c19`.
- Refund recipient (buyer): `0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c`.
- Refund amount: `200000000` nanoTON = 0.2 TON.
- Exact inbound/outbound Message Cell hash: `d428e0e1373b2e7094bb61d5cc749fc7a47ce4dc80bbb52b756b9f81722f96a3`.
- Recipient message body hash: `d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413`.
- Recipient transaction cell hash: `5850ad2c59934cf8ceeafabab11f93d755667af4c32c73b1a9ec0aa62de9b81c`.
- Result flags from log: `exactMessageAndAmountVerified=true`, `sourceTransactionIncluded=true`, `recipientTransactionIncluded=true`, `fullMessageHashIndependentlyVerified=true`. The imported refund verifier also checked transaction status, non-bounce, unique message and amount.

## Scope and unresolved gates

**PASS: historically pinned, authenticated same-shard testnet Vault-to-buyer 0.2 TON refund and two-account evidence.** No new purchase, deployment, signing or broadcast.

**Do not claim general settlement finality:** the direct inclusion helpers still report `cryptographicTransactionInclusionVerified:false` by design; the workflow composes separately verified shard proofs and exact block bytes rather than changing helper flags. The artifact is evidence for this specific historical transfer only.

**F05-02 seller payout remains OPEN:** verify a historical seller settlement and final recipient credit against authenticated proof; if different shards, authenticate and pin both blocks independently.
**F05-01 buyer NFT ownership remains OPEN:** authenticated NFT getter and delivery proof.
**F03-01 operational independence review remains OPEN.**
**S09 mainnet NO_GO.**

Avoid repeating this passed historical refund flow without changed evidence.
