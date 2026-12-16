# V4 stage 3 — P2 direct purchase restoration (2026-12-16)

## Authority and scope

Restore the accepted rules in [V4_OFFCHAIN_CHANNEL_DESIGN_2026-12-08.md](V4_OFFCHAIN_CHANNEL_DESIGN_2026-12-08.md), notably lines 22, 42, 64 and 89, consolidated in commit 00680ee5ada2f8b4aab0ec67ca75505c2d587fda. Later accepted group support and GRAM UI labels remain applicable. P1.3 belongs to stage 6; the auction checkpoint 4c00d59 and seven-stage sequence remain unchanged.

No unpaid reservation, no implicit checkout lock, no one-active-order-per-buyer commercial restriction. A payment intent is a nonexclusive authenticated quote, not a sale or a financial order. Multiple verified buyers may prepare payment. The first payment effectively accepted by a shared on-chain admission mechanism earns the exclusive purchase right. Other payments must be reconciled and safely returned to the original payer, not marked sold. No financial rollout is authorized by this document.

## Immediate compatibility changes

- Detail page no longer calls the reservation action; purchase remains disabled until the new mechanism is implemented and separately authorized.
- Catalog reports reservationsEnabled=false. Telegram-login explicitly rejects new reserve-offchain-order requests, even if a stale flag is true. Existing snapshots, cancellation, pilot, appeal and delivery functions remain available under their own existing gates.
- Historical unpaid reservations, SQL RPCs, indexes, fixtures and test evidence remain intact; do not delete or change funded orders. Expired legacy reservations cease to block catalog per existing semantics. Keep existing administrative restrictions, ownership observer, metadata and public-origin allowlist.
- Deployment gate: set V4_OFFCHAIN_RESERVATION_PILOT_ENABLED=false in production; verify no live unpaid reservations remain, verify direct API rejection with old client, and check catalog and historic order access. Do not turn on other gates.

## Verified gap in current contract

ChannelEscrowV2 is a testnet-labelled per-order vault. Its funding guard serializes only payments to the same vault, not different vaults for the same Telegram chat. A server database winner, an index on an unpaid order, or independent vault state alone cannot enforce the agreed first accepted payment rule. Do not deploy mainnet by changing network labels.

## Next design candidate (not implemented)

Review a shared per-asset admission coordinator that serializes purchases for a canonical chat identity across listing revisions. A common contract or deterministic admission contract must prevent two funded winners; never create two independent gates on relisting. Bind quotes to stable asset identity, listing epoch, seller, buyer and recipient commitments, exact amounts, fee and reserve, network, contract identity, expiry and unique request. A fresh ownership check and recipient confirmation are required before authorizing a payable quote. Design authenticated publication/revocation of listing terms so stale or suspended listings cannot accept new purchases once on-chain revocation is effective; explicitly address asynchronous races and in-flight payments. Avoid putting unnecessary Telegram identity data on-chain. Existing vault architecture may be reused only with a proved winner-admission boundary and safe asynchronous handoff. A shared coordinator is a candidate, not a settled implementation choice.

Winner means first qualifying transaction accepted by the authoritative contract, not first frontend click, first wallet broadcast, or first indexer notification. Explicitly model nonwinner, wrong value, duplicate, stale quote, late arrival, rejected/bounced refund and unknown transaction outcomes. Funds must be accounted for until finalized return, not assumed refunded from a bounce or a timeout. Refund principal to the original payer; cost policy, gas budgets and compensation need review against the archived business rules. Do not use the 24h cancellation wait or 1h protection period for losing payments that never won a sale; those rules govern accepted funded orders. Do not release a funded asset until a terminal settlement/refund is independently verified. Reconcile chain finality and durable backend state idempotently; no silent mainnet enablement.

## Required implementation and acceptance order

1. Close legacy unpaid intake and verify existing data and read/cancel compatibility.
2. Audit current contract, testnet proof and backend data model; specify admission and refund state machine, funding/gas bounds and listing version protocol.
3. Implement isolated nonexclusive purchase intents and shared admission candidate with test-only keys and fixtures. No actual payment UI or signing/broadcast authority.
4. Emulate simultaneous distinct buyers, duplicate submissions, expiry, stale listing, revocation/acceptance races, insufficient funds, bounced refund, message retries and payout/return exclusivity. Require only one accepted order per asset and no lost or duplicated principal.
5. Controlled testnet integration and independent receipt reconciliation. Production remains closed pending explicit approval.

P2 ends only when the new purchase/admission design and isolated tests are accepted. P3 handles controlled payment integration and subsequent stages follow existing roadmap. Previous five-minute reservation CI success is evidence of a superseded pilot, not evidence of the new payment admission.
