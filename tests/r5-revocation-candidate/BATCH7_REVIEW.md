# R5 batch 7 release review / NO_GO

Evidence scope: synthetic offline CI only, branch r5-w5-identity-only. Baseline 719ddb5382e42bd177d884d373d5601a1cb18719, run 50094407574: 2 jobs passed; 25 Deno tests; 14 observed PostgreSQL lock races; source-shaped OAuth and quarantine checks passed.

## Archive preparation, not actual staging source
Pinned repository baseline blob identifiers (not live deployed checksums):
| Path | Git blob | Scope |
|---|---|---|
| `supabase/functions/v4-telegram-login/index.ts` | `1a7321ec594387410688f00c764450b78af2bc91` | repository baseline only |
| `supabase/functions/v4-telegram-login/test-wallet-proof.ts` | `cfc83d9ad33809b81970e585e633c3efdf654ec2` | repository baseline only |
| `src/lib/offchain-device-session.ts` | `caeca0f7e3a4ed1024d1c8140b14ceffbfe3dde6` | repository baseline only |
| `src/lib/offchain-isolated-wallet.ts` | `713bb9a3fb6f3b5220ca317cbff49a6ba85e4d2e` | repository baseline only |
| `supabase/operations/v4-telegram-login.sql` | `19702f20095fd988edb4578e9a2fa4f794a79812` | repository baseline only |
| `supabase/operations/v4-telegram-login-profile.sql` | `f7b054ad59c146c4278c83fa445f39790e44cd35` | repository baseline only |
| `supabase/operations/v4-offchain-payment-eligibility.sql` | `f000ba946ca2d6ab09481b3604bb77c666e387e2` | repository baseline only |

Before any authorized staging release, capture exact deployed Edge source, imports/config, dependency locks, static frontend source/build manifest and server/QR helper; manually review and redact secrets, tokens, proof payloads, QR/deep links, customer identifiers and environment values. Record redacted SHA-256 digests, deployed version and source provenance. Do not archive runtime logs or private wallet material. Compare against repository baseline and candidate. Actual staging source and local frontend snapshot are still missing. No live retrieval or deployment performed.

## Candidate changes and limits
- CORS preflight accepts pinned origin, POST and explicit header allowlist only; no credentials header. Bounded JSON stream size and read timeout; server operation cancellation and actual gateway timeout still require integration.
- OAuth wrapper delegates token exchange and cryptographic verification to trusted server port, checks nonce, allowlist and repeated session scope, dispatches source-shaped atomic finish RPC. Actual OAuth provider adapter and callback integration are not done.
- Browser event binding seals on storage recovery marker change, pagehide, offline, or host auth change. This is local state protection only; server revocation may remain unconfirmed. No real DOM, cross-tab event delivery, mobile device or TonConnect bridge test. Existing TonConnect adapter pins production manifest and must not be reused as staging without independent review and staging-specific manifest pinning. 
- HTTP proof regression uses generated synthetic keys and mocked persistence, not actual database or live proof material. Existing separate SQL lock and persistence tests retained.
- Migration sequence and forward-only quarantine remain in review-only paths. Require actual schema/owner/grant/consumer inventory, reviewed clone rehearsal, no legacy route bypass, rollback approval and stop/drain before any authorized staging change. Quarantine must preserve challenge and proof records.
- No real payment, payment signature, transactions, channel ownership transfer, production merge or deployment. All original R4/R5 blockers, actual physical device matrix, rate/CAPTCHA, actual source archive, actual backend/DOM integration and end-to-end staging tests remain open. Do not label R5 complete on CI success.
