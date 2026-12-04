# S08-F03-01 — Independent 3/3 operator challenge handoff (testnet-safe, NON-SETTLEMENT)

**Status: PREPARED / F03-01 OPEN / S09 NO_GO.** This artifact is a canonical human-readable audit challenge, **not** `buildV3SettlementStatement`, a new order, a settlement authorization, a refund request or a valid on-chain opcode payload. Never use it in `assembleIndependentSettlement` or broadcast it. No signer seed or private key belongs in GitHub or shared tooling.

## Canonical challenge

This exact UTF-8 challenge is the message to be independently reviewed and signed. SHA-256 of the UTF-8 bytes can be independently computed on each operator machine; signature must be Ed25519 over the **32 raw bytes of SHA-256 digest** (not the hex text). This is a *custody/review challenge only*, and does not substitute for a final 3/3 canonical settlement statement under the F03-01 release gate.

```text
TON-MARKETPLACE-V3/F03-01/INDEPENDENT-OPERATOR-ATTESTATION/V1
environment=TON-TESTNET
networkGlobalId=-3
verifierThreshold=3
purpose=offline-custody-and-independent-review-challenge-only
settlementAuthorized=false
broadcastAuthorized=false
mainnetAuthorized=false
historicalS07VerifierThreshold=2
historicalEvidenceMasterchain=98360221
historicalEvidenceShard=103540951
referenceF03FinalityRun=46560844004
referenceF05NftOwnerRun=46733033341
referenceF05SellerCreditRun=46729392547
referenceF05BuyerRefundRun=46720841745
requiredSigners=0,1,2
expectedReview=review-evidence-independently-before-signing
```

Only the lines inside the fenced block, separated by LF and ending with a single LF, constitute the challenge. Signers must agree on the identical raw byte encoding and hash. Do not use current machine timestamps to regenerate the payload.

## Approved public-key index mapping (previous offline possession report)

- Index 0 / 迈克 / Windows 11: `ca7a36e92d25f94e480c2fcc2ea9a275a2e24d86bae9f0ff008dbcedaec7beb1`
- Index 1 / 约翰 / Debian 12: `bf53171515a6fdd03448391d4a97882dae78b582bfdcfbbe720ffbca6d9a11b3`
- Index 2 / 乔 / Windows 10: `2f5f127c63a371873b347b324cb600aa5abe7ea5aa6de909956b8f58ac45c427`

These keys were previously checked for offline possession. For operational F03-01 approval, independently corroborate each with the **new isolated 3/3** deployed Verifier getter; the historical 2/3 Verifier keys do not qualify.

## Signing/audit evidence procedure

1. On their own device, each signer retrieves the immutable challenge text and the historical evidence references above. Independently validate finality, NFT buyer ownership and credited payouts from prior proof artifacts and record methodology; do not merely rely on a shared screenshot.
2. Each signer separately records review time, local network and evidence IDs, proof check result, acceptance/rejection, rationale, device and access/recovery proof references, and own index and public key.
3. Only if independently accepted, signer locally produces Ed25519 detached signature over the SHA-256 digest of the exact challenge UTF-8 bytes. Never export the signing seed. The packet contains only index, public key, challengeHash, signature (64-byte hex), and separate audit record reference. Public-key signature verifier should check all three packets share an identical challenge digest and use the exact pinned keys; ensure 2/3, duplicate, swapped index, wrong hash and forged signature all fail.
4. The reviewer 迈凯森 independently inspects recovery/access evidence, the three distinct operator audit trails, signatures and proof-method records. The reviewer records PASS/FAIL and exceptions only after real inspection.

## Important acceptance boundary

This challenge can establish extra **device-specific signing possession and independent human review** when supported by genuine trails. It deliberately is *not* an on-chain settlement statement: `v3-independent-signing.mjs` and `v3-independent-settlement.mjs` require a structured canonical TON Cell and an actual reviewed statement hash/expiry/operation/query. Therefore this offline challenge alone **does not close F03-01** under the existing acceptance rule requiring three independent signatures on the same approved canonical settlement statement. If the signed canonical statement is needed, prepare it only from an explicitly approved, existing testnet event with verified operation/query IDs and safe validity window; never invent these fields from the historic 2/3 order.

Outstanding acceptance items remain: proof of custody/recovery controls, independently reviewed canonical testnet settlement statement and three matching original detached signatures, reviewer decision with supporting evidence. No mainnet transaction, funded transfer, or weakened quorum.
