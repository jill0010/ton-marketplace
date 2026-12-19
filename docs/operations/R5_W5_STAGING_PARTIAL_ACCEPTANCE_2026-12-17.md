# R5 W5 staging partial acceptance — 2026-12-17 (NO_GO)

Evidence checkpoint only; not final R5 acceptance. No production deployment or payment release authorized.

## Verified evidence
- Dedicated staging identity-only page, exact test manifest domain and publicly reachable manifest/icon, HTTP 401 for unauthenticated app page; operator-provided browser and PowerShell evidence.
- Windows desktop browser and physical Tonkeeper W5 testnet identity-only QR connection succeeded. Four server-side verified proof records observed; reconnect generated distinct challenge. Latest verification 14:57:01 UTC and expiry 15:02:01 UTC.
- Manual disconnect cleared frontend verification; reconnect and hard reload behaved as expected. Operator screenshots showed automatic display expiry after the configured 240-second interval (screenshots alone do not establish exact firing time).
- Database expiry fields showed 300-second lifetime; read-only query at 15:02:04 UTC showed four expired proof records and zero unexpired records.
- Chrome and Edge identities were independently authenticated; no automatic wallet state restoration. Distinct live session bindings observed. This does not establish end-to-end cross-session replay rejection.
- Expired unused challenge rejected at database function layer, with no additional proof record. Proof payload primary key confirmed.
- Operator runtime screenshot confirmed all four temporary wallet pilot flags false after exercise; payment, broadcast and ownership transfer flags false. This is evidence of reported runtime state at that time, not a continuous monitoring guarantee.

## CI
Commit 4c0a66fff4e132d8d4c0d41d6fb28b5cfa575681:
https://github.com/jill0010/ton-marketplace/actions/runs/50086030558
Job proof 154419203358: success, 7/7 steps successful, Deno 9 passed / 0 failed. Synthetic keys and mocked account GET and RPC responses only. Added regression verifies the application passes its session binding and fails closed on rejected consumption; persistence is mocked.

## Open blockers
- Live duplicate and cross-session replay acceptance tests not completed; prior live cross-session test was blocked by tool safety checks. Do not reuse real authorization material. Separate synthetic regression evidence is not equivalent to end-to-end verification.
- Server-side immediate revocation not implemented or verified. UI disconnect and TTL expiry do not prove immediate server revocation. Preserve consumed challenge tombstones in any future revocation design; distinguish revocation from expiry, serialize cancellation and verification, scope actions to authenticated session, and test idempotence and late callbacks.
- Staging adaptation and local frontend/QR helper not fully versioned and reproducibly deployed from this branch. Archive reviewed sanitized source separately; no secrets or live payloads.
- Original R5 physical checklist remains authoritative; mobile universal link, rejection, network loss, provider failures and other unobserved scenarios remain open. Do not substitute the informal W5 checklist for the original R5 checklist.
- All previously established production release blockers remain in force. No new transactions, payment signatures, or channel ownership transfers. No merge or deployment authorized by this evidence checkpoint.

No identifiers, wallet addresses, tokens, signatures, QR links or challenge payloads are included in this evidence summary.
