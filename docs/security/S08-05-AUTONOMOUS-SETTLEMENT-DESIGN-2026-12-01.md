# S08-05 — Autonomous settlement design decision (2026-12-01)

> **SUPERSEDED — 2026-12-01.** The owner explicitly abandoned this temporary autonomous-settlement proposal and restored mandatory independent 3/3 settlement attestation as the development baseline. All proposed implementation steps and signer-enrollment suspension below are historical, not active instructions. Preserve historical evidence and S01–S10. F03-01 remains open pending operational custody, independent evidence review and exact on-chain binding. No mainnet approval or deployment authorization.


Status: DESIGN / NO-GO. Owner requested 24/7 customer-driven trading without external signer dependency. Preserve S01–S10 and Marketplace V3 product scope. Suspend F03-01 operational signer onboarding; do not mark it passed. Existing deployed contracts and historical evidence remain unchanged.

## Corrected source baseline
ReserveVaultV3 currently dispatches the 0.2 TON reserve to the buyer with RichBounce, records inFlight and waits for SettlementAttestationVerifiedV3 to account for paid or returned principal. Its bounce handler deliberately does nothing. MarketplaceReserveV3 EscrowReleasedV2 authenticates Escrow and order identifiers, records delivery, dispatches seller/platform payouts and then requests reserve refund. Thus the current quorum is a reserve accounting dependency, not a prerequisite to the initial NFT release. Seller/platform dispatched status is not proof of credit.

## Proposed architecture and non-negotiable invariants
Prefer authenticated asynchronous messages and deterministic per-order accounting, not replacing three signers with a single privileged signer. Ordinary listing, purchase, release and reserve refund must not require an operator. Preserve full 0.2 TON principal and separate operational funding. No timeout or missing bounce is proof of receipt; no duplicate payout based on uncertainty. Arbitrary TON wallets need not implement receipt callbacks. Do not assert independently verified recipient credit from dispatch alone.

Evaluate two alternatives before implementation:
A. Direct push with explicit dispatched/unknown state, authenticated correlated rich-bounce recovery, actual returned-value accounting, bounded retry only for proven returned funds, and permissionless safe recovery triggers. Successful credit is independently observable off-chain but must not be a mandatory operator gate. Never label dispatch as confirmed credit.
B. Per-order buyer claim entitlement with authenticated buyer claim and the same bounce/accounting rules. Adds customer interaction; use only if necessary, since owner wants automatic normal settlement.

Prefer A subject to feasibility and security tests. A bounce must match expected sender, original operation/query/order/amount and message identity where available, and actual inbound value; a forged or stale bounce must not restore principal. If return is deficient, preserve explicit shortfall and require funded compensation before retry; no use of another customer's principal. If exact correlation cannot be established, fail closed rather than weakening safeguards. Permissionless recovery may trigger only a previously authorized destination and amount; no caller-controlled beneficiary. Do not claim that a chain-local contract can read arbitrary recipient transactions or prove finality without a verified proof mechanism.

## Implementation order
1. Inspect actual RichBounce encoding and existing coordinator/marketplace bounce tests; prove the Vault can authenticate and correlate a returned refund and account for real returned value. Add focused local emulator tests before changing production release gates.
2. Design explicit dispatch/unknown/returned/shortfall semantics, bounded retry and recovery of failed dispatch action. Check ordinary wallet compatibility and fee funding. Preserve historical ABI or version changed storage/messages explicitly; no silent migration of funded Vaults.
3. Only after tests demonstrate safe recovery, remove mandatory quorum from the new normal path and update Coordinator/Marketplace interfaces and UI status as needed. Keep old verifier evidence historical; do not remove it merely to make tests green.
4. Focused tests: normal wallet, rejecting wallet, forged/stale/duplicate bounce, deficient return, failed action, repeated trigger, concurrent orders, principal conservation. Then targeted testnet acceptance with explicit testnet-only authorization; no mainnet transactions.
5. Reassess F03/F05 (including independent NFT ownership and recipient credit limitations), freeze affected code hashes and final StateInit, then S08-05 release review. S09 remains NO-GO pending review and separate authorization.

No implementation, deployment, key generation or chain transaction is authorized by this design document itself. Alternative A is a proposed engineering choice, not an established proof of safety.

## 2026-12-01 — Post-CI protocol safety review (commits 3b01c26, 450fb9c)

GitHub Actions completed successfully for both commits. These are regression/build results, **not** evidence that production autonomous settlement is safe.

### Critical issues that block removing quorum

1. **Uncorrelated rich-bounce body:** Current Vault checks buyer sender, opcode, order, operation/query numbers, original amount and returned amount. It only checks that `dispatchMessageHash != 0` and does **not** compare a bounce to the exact outbound message hash. The included message fields do not independently authenticate a specific outbound action. Any proof of bounce authenticity must rely on protocol-enforced bounce semantics plus strict correlation and, where supported, the exact original message metadata. Synthetic `net.send(buyer, createMessage(...).bounced())` is a message-injection fixture, not a proof that the real outbound message bounced.
2. **Attestation/bounce race:** The new `operation.activeStatementHash != 0` guard stops a bounce from restoring funds while a signature statement is pending, but does not account for the actual returned value if such a race happens. Funds can remain quarantined or stuck. Existing verifier callbacks still depend on off-chain signer statements.
3. **No recipient-credit confirmation for arbitrary wallets:** TON message delivery and asynchronous execution are not the same as independent evidence of the beneficiary balance credit. An absence of bounce is not conclusive proof. Do not change `inFlight` to `paid` using a timer or silence. An optional off-chain observer can inform UI, but must not become an untrusted state-transition authority.
4. **Retry and recovery:** Status 4 permits exact principal top-up; status 1 permits one retry. Genuine full bounce returns may transition directly to status 1. The current tests cover modeled synthetic return but not a true rejecting-wallet bounce through the Vault's actual dispatch. A deficient bounce requires explicit funding; repeated and racing messages must be tested with realistic message traces.
5. **Post-deployment incompatibility:** Changes to the vault code hash change its deterministic StateInit address and its coordinator's pinned vault code. Existing deployed Vaults do not migrate automatically. Freeze/recompute final code hashes and addresses only once final candidate passes targeted tests.

### Accepted engineering direction

Continue with the existing Vault/Coordinator/Marketplace and S01–S10 framework. The next implementation should establish an actual rejecting-wallet end-to-end bounce trace, exact single-operation value accounting, and a safe terminal/unknown accounting model for ordinary wallets that never send callbacks. If that model cannot establish required on-chain settlement invariants, use a **claimable reserve entitlement** for buyers rather than removing signer verification by weakening ledger correctness. A buyer-claim option must not assume a wallet implements a contract callback; it can require a buyer transaction and therefore has a UX trade-off. Do not automatically represent it as equivalent to uninterrupted zero-click settlement.

**Status:** Signature removal is blocked; S09 NO-GO, no mainnet action authorized. F03-01 human signer enrollment remains suspended, not passed. Historical tests and archived F04 provenance remain valid for their exact source commits, not for future changed code.

## 2026-12-01 — Actual rejection trace acceptance for e795f95

**Verified**: Contracts workflow #46588031430 and V3 Candidate Build Check #46588031595 completed successfully at commit `e795f95efa515ec45a1a306c560886053e91564d`. V3 Candidate job 142438623607 explicitly reports `production vault actual rejecting recipient rich bounce and funded retry succeeds` as PASS. This is **local emulator execution**, not a real TON testnet transaction, live recipient-finality certificate, or mainnet release approval.

The new test deploys the existing test-only `S04P001RejectOnceRecipient`, binds the Vault in the initial deploy message, funds the Vault, triggers its actual refund dispatch, observes an actual compute failure (recipient exit 814), traces protocol-generated RichBounce to the Vault, verifies returned amount and a separate top-up, then enables the recipient and validates exactly one successful second delivery. The buyer fixture's `received` getter confirms delivery in the emulator; the Vault deliberately remains status=2 with `paid=0` absent independent confirmation.

**Update to prior blocker 4**: a protocol-generated rejection trace has now been verified in the emulator, superseding the older statement that only synthetic bounce injection was tested. Remaining blockers: false/forged *matching* messages and correlation provenance, outstanding attestation/bounce race, receipt/finality accounting for ordinary wallets, permissionless and bounded recovery with failed action handling, and targeted testnet evidence. No 3/3 signature path removed, no production deployment or mainnet transaction.

**Next focused engineering gate:** do not adopt an absence-of-bounce timeout as receipt. Specify and test explicit `inFlight/unknown` treatment or claimable-entitlement alternative while preserving financial conservation and preventing double payment. Distinguish observer evidence from on-chain authorization. Freeze new bytecode hashes and final StateInit only after changes and acceptance are complete.
