# S08-05 — Autonomous settlement design decision (2026-12-01)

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
