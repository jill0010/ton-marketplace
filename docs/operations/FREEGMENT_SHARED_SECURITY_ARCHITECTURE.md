# Freegment — accepted architecture direction: shared security, six asset adapters

Decision recorded 2026-12-18 following explicit user approval. Architecture direction only; implementation and production readiness are not implied.

## Shared security foundation
Use the R5 reviewed primitives where their threat models fit: native identity/session binding, TON Proof wallet identity (not asset ownership or payment approval), nonce/expiry and replay protection, disconnect/revocation and cross-tab coordination, administrator MFA and least privilege, scoped async operations, exact integer amounts, idempotent order transitions, isolated tests, dependency integrity and evidence retention. No client assertion grants server authority. Preserve asset-specific operation admission and independent server checks. Scope all evidence and idempotency keys to actor, session, network, asset kind, immutable asset identity, action, order and revision as applicable. A proof for one asset or action must never authorize another.

## Asset-specific adapters
| Asset | Verification and delivery boundary |
| --- | --- |
| Collectible username | Official collection and item/code validation, current on-chain owner, canonical name-to-item mapping, independent final ownership and escrow evidence |
| +888 collectible number | Official collection, item/code, current owner, number-to-item mapping; minimize number-related private data; never request login codes |
| Collectible gift | Verified series/item identity and current on-chain owner for exported NFT; separate supported Telegram-native gift path if not on-chain, with eligibility and transfer evidence; public metadata is not ownership proof |
| Channel | Telegram identity, exact chat identity, owner authority, permitted transfer prerequisites and independent observation of final ownership |
| Group | Exact group identity and current owner, group-specific permissions and independent final delivery observation |
| Bot | Exact bot identity and supported owner-transfer capability; never treat bot username or possession of a token alone as final ownership evidence |

Use separate chain/Telegram evidence adapters and explicit supported capability gates. Unsupported or ambiguous assets fail closed. No generic delivery method, blanket collection allowlist, reused proof as transfer authorization, or payment-signature request in identity-only flows.

## Proposed sequence
- R5: finish existing offline safety acceptance and preserve current release blockers.
- R6: inventory existing paths, extract shared security interfaces, establish cross-asset and cross-action denial tests.
- R7: username and +888 asset-specific offline acceptance, collection/item/ownership, mock settlement and error recovery.
- R8: gift-specific offline acceptance, distinguish on-chain and Telegram-native states.
- R9: six-category integrated offline review, independent gates, evidence and separate release decisions.

These are roadmap labels, not implemented stages or permission to deploy. Asset-specific security reviews and actual device acceptance remain separate. All eight existing blockers in V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json remain not_verified; production NO_GO, real payments/trades disabled in release policy. No actual environment deployment, database change, real payment, payment signature, transaction, or channel ownership transfer authorized by this decision.
