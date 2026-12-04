# S08-05 / F03-01 — Independent 3-of-3 signer operational acceptance

**Status: OPEN / NO-GO for S09.** This is a testnet-safe, non-secret operational handoff. It is not evidence that independent key custody has already been established and is not permission for Mainnet signing, deployment, or payment.

## Existing verified code boundary

- The production verifier's intended release policy is **3/3** distinct public keys; the Mainnet deployment source specifies `threshold: 3` and `networkGlobalId: -239`.
- `contracts/marketplace/scripts/v3-independent-signing.mjs` signs an externally approved statement digest using **one** signer key per invocation, and `aggregateQuorum` requires three distinct pinned public keys, indices 0, 1, 2, and three verified detached signatures. Its unit tests already cover missing, duplicated, altered and forged signatures.
- `contracts/marketplace/scripts/v3-independent-settlement.mjs` assembles signature packets without private seeds. The existing historical Testnet attestation is not independent operational custody evidence.
- These software properties demonstrate a cryptographic 3/3 threshold, **not** three separate human or organizational custody boundaries.

## Acceptance evidence to collect from three separate signers

For each signer **0, 1 and 2**, independently capture all the following **without committing private data**:

1. **Operator / accountability:** a distinct accountable operator identifier, a different custody administrator, and a named backup/incident escalation contact. The same individual controlling all three signing keys does not qualify.
2. **Key custody:** the device or HSM class, access-control ownership, backup/recovery control, and a review record proving no other signer or central aggregator can export or authorize this signer's private key. Do **not** store any seed, mnemonic, password, HSM credentials, or unredacted access logs in GitHub, Actions, chat, or the evidence bundle.
3. **Public-key binding:** the 32-byte Ed25519 public key (and its exact unsigned 256-bit decimal representation for the deploy script), separately agreed to by its owner and matched to the intended on-chain `verifierValidatorKey(index)`. All three must be distinct and nonzero.
4. **Independent evidence check:** a dated record of which chain-finality and transaction-inclusion proof was reviewed, the canonical settlement statement hash, network global ID, verifier epoch, expiry, order/vault/operation/query IDs, and why the operator approved or rejected signing. A shared central RPC screenshot alone does not qualify as an independent verification.
5. **Signed challenge:** in isolated **offline/testnet-safe** conditions, sign the same approved test statement with the respective key, return only public key, signer index, statement hash, signature, and an audit record. Assemble all three detached packets with the existing `aggregateQuorum` validation. Confirm rejection when a packet is removed, repeated, replaced, or signed for a different statement.
6. **Compromise response:** document how a suspected compromised signer is disabled, how a 3/3 outage halts settlement, and the authorized procedure for validator rotation and revalidation. Key rotation is a separately reviewed governance/deployment operation, not a fallback to a weaker threshold.

## Release acceptance gate

- **F03-01 PASS requires:** three actually separated custody/operator records, individual proof-review decisions, three independently generated detached signatures matching the final approved public keys and the exact immutable statement, and independent reviewer approval of the evidence.
- **Never infer PASS from:** three different public keys, three signatures created in one script/process, local emulator tests, a self-declaration of separation, a 3/3 on-chain getter, or historical receipt finality.
- **Keep NO-GO** if any operator is unassigned, custody separation is unverified, one person or service possesses all three seeds, proof review lacks a reproducible record, or a central aggregator can sign for an operator.
- After actual F03-01 evidence is approved, **F04 remains a separate gate:** freeze final source SHA, compile/attest all five production code hashes, approve full StateInit identities/addresses/network/nonce, and preserve future post-deployment read-only comparison. **F05 independently authenticated NFT-owner and final recipient-credit checks remain separate release boundaries.**
- Actual **S09 Mainnet** signing, deployment, or real-money transactions require an additional explicit owner authorization. Do not execute them as part of F03-01.

## Status at 2026-12-01

| Check | Result |
| --- | --- |
| Detached 3/3 signature verification implementation and regressions | Existing code/test coverage |
| Historical Testnet transaction finality | Previously PASS for the specific historical order |
| Three separated real operators and key custody | **NOT EVIDENCED** |
| Three independently reviewed proofs and external signing audit trails | **NOT EVIDENCED** |
| Independent reviewer release approval | **NOT EVIDENCED** |
| S09 Mainnet release decision | **NO-GO** |

This file is an acceptance checklist, not a completed acceptance form. No operator names, private material, attestations, or approvals are fabricated.

## 2026-12-01 — Actual S07-09 on-chain Verifier incompatibility (read-only, BLOCKER)

Actions [#46668649453](https://github.com/jill0010/ton-marketplace/actions/runs/46668649453), at commit `8d2aa365955fa57ee89d0661b3860d1b13880e16`, queried the **actual settled S07-09 order's** verifier `kQALNPtOZ5AIkaEwf4hoDTdJwgVttAwDq2ONZwuJTTzrZy-k` (raw `0:0b34fb4e67900891a1307f88680d3749c2056db40c03ab638d670b894d3ceb67`). Query completed; the workflow deliberately failed on policy mismatch, **not** RPC or build failure. Observed network `-3`, epoch `1`, threshold `2`, and public keys at indices 0–2 (unsigned decimal):

- 0: `41342504511421031216359151772997008361520885874590610453802248433713791789750`
- 1: `70196674598014218319300736070722549539525448612563048212591029421895869851173`
- 2: `107081252761244582133121058092518624768332978352580661449874361986314605721472`

The separately enrolled 2026-12-01 signer keys (indices 0, 1, 2) do **not** match the on-chain keys. Three different public keys or offline challenges cannot change an immutable on-chain validator set. Preserve the negative result; do not downgrade or falsify it to make CI green.

**Source topology constraint:** `SettlementAttestationVerifierV3.tolk` has no validator-key/threshold/epoch rotation message. `ReserveCoordinatorV3.tolk` pins the Verifier in StateInit and has no setter; each per-order Vault pins its Verifier in StateInit. `MarketplaceReserveV3.tolk` permits the original Coordinator configuration only before the first order (`nextOrderId == 1` and `!coordinatorConfigured`). **Deploying only a fresh Verifier cannot rebind the existing settled Marketplace or its already-created Vaults.** The historical deployment script deliberately set `threshold: 2`, and its existing binding verifier also expects `2`; both are historical rather than 3/3 acceptance scripts.

**Required engineering decision before any Testnet deployment:** devise an isolated **fresh** 3/3 Testnet candidate topology with the three new public keys, exact network/epoch/StateInit, immutable Marketplace↔Coordinator↔Verifier↔Vault bindings and no reuse of a settled order. Scope the candidate separately from S07-09 historical evidence and avoid claiming its success without new controlled testnet acceptance. Do not re-run the historical funded purchase/deploy workflow; it is permanently disabled. Any Testnet deployment or funded transaction requires separate explicit approval and wallet safety checks. No Mainnet transaction is authorized. F03-01 remains OPEN; F04 final artifact provenance and F05 focused review remain release blockers, S09 remains NO-GO.
