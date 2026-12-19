# R5 staging integration preparation batch 2 — NO_GO

## Sanitized entrypoint structural archive (not raw source)
Read-only retrieval of deployed v4-telegram-login v10, JWT verification true, deployment-reported SHA-256 b1bf41b8247b4fbea99d188afadf1749c578ecb09950dc61e90727969e404922. The API returned 114 lines of entrypoint source. This is a manually minimized structural record, NOT a byte-for-byte redacted source archive or independently recomputed digest. No live source literals, project reference, allowlist values, credentials, URLs, tokens, proof material, customer data or environment values are copied. Exact five matching dependency blobs remain in STAGING_INTEGRATION_PREPARATION.md. Deployed entrypoint and import map need private operator-reviewed source preservation.

Observed imports: supabase-js 2.118.0, jose 6.1.0, local PKCE, wallet-proof and photo URL helpers. Entrypoint authenticates via getUser/getClaims, checks origin, reports safety status, accepts only status/start/finish/logout/identity proof issue/verify. OAuth finish claims state, performs provider exchange and JWT verification (RS256, issuer/audience, sub/iat/exp/nonce required, max age 5m), then stores profile. Wallet branch delegates existing proof verifier with RPC forwarding. No candidate revoke, state query or close-session route currently present. Literal false safety fields are source observations, not a live flag check. No network request to the deployed endpoint performed.

| Observed old call path | Candidate target / required decision |
|---|---|
| v4_telegram_login_start | r5_oauth_start |
| v4_telegram_login_claim | retained trusted one-time claim; audit start/claim/finish ordering |
| v4_telegram_login_finish_profile | r5_oauth_finish_profile atomic guard registration |
| v4_telegram_login_logout | r5_oauth_logout exact revision + guard close |
| v4_offchain_claim_request | trusted rate adapter, no client-supplied scope |
| v4_offchain_issue_test_wallet_challenge | r5_issue_test_wallet_attempt, legacy issuance must be disabled |
| v4_offchain_consume_test_wallet_challenge | reviewed replacement requires guard and revocation marker |
| status identity query | trusted live session lookup; no proof validity from browser |

Legacy v4_telegram_login_finish also exists in repository SQL and has service execute grant, even though not observed in deployed entrypoint. Do not simply revoke shared functions required internally by invoker wrappers. Review ownership, role inheritance, direct grants, internal call graph and every deployed consumer; design narrow trusted boundary before migration. The new ACL test documents service grants and denies clients on source-shaped fixture only. It does not prove live ACL, old wallet issuance absence, or production privileges. Legacy paths remain explicitly blocked for release. Quarantine from batch 1 is forward-only, not a destructive down migration; stop/drain, review actual target and preserve evidence. No live schema change.

## Frontend candidate
New staging-wallet-boundary.ts is an injected connection-only factory boundary; exact configured HTTPS staging manifest, TESTNET -3, no restore, exact two identity items, no extra URL parameters; invalid response closes locally. This is not a real TonConnect SDK implementation or a deployed page. Strict link shape may reject actual SDK output; compare against approved SDK version and device only after explicit staging authorization. Existing production-manifest adapter is unchanged. Factory must independently be pinned to approved staging origin and bridge, ephemeral storage, 110s connection / 240s display, identity-only verification and abort/seal behavior. Never persist or log link/QR/proof. No actual wallet used.

Recovery signal contains only a constant notification, no identifiers. Incoming messages only seal local state; never grant authority or invoke remote recovery. Explicit user recovery uses trusted current scope and server-first close + read-back; sends notification only after confirmed closure. Host must wire real same-origin BroadcastChannel, storage and auth events, separate trusted scope from sealed controller, handle unsupported browser and timeout, and test real event delivery. Signals are advisory, server admission is authoritative. No actual browser or bridge connection here.

## Deployment review gates
1. Private sanitized full entrypoint/import-map/local frontend snapshot and reproducible lock/build; current report is structural only.
2. Live staging schema inventory, old RPC consumers, grant/owner/RLS/SECURITY DEFINER review, legacy-path isolation; dedicated approved clone migration/quarantine rehearsal. No production changes.
3. Wire real trusted SDK/JWT, OAuth and rate/CAPTCHA adapters, strict origin/manifest, validated testnet link, real SDK and browser event behavior.
4. End-to-end synthetic HTTP-to-database tests, independent staging-only release approval, then original 12 physical device acceptance cases. No funding, real payment, payment signatures, transaction or channel ownership transfer.
5. Original eight production blockers remain not_verified. No production merge, runtime flag change, deployment or database modification. CI for this candidate pending.
