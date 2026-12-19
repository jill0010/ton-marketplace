# W03-B3-Integration — native Supabase candidate acceptance

Owner: Role A, Issue #19. Scope: V3 fixed-price buyer flow only. Base: accepted W03-B3-Read, PR #40 (6639050). This document is a candidate test specification, **not** an operational rollout or a trading approval.

## Isolation and gate

- Dedicated GitHub-hosted candidate CI runner, no environment, secret references, bearer token reuse, linked Supabase project or network access to blockchain endpoints. Local CLI v3.7.0 tarball integrity verified against upstream release SHA-256; the runner records the actual local service image identities. The CLI chooses the service image tags; those individual service tags are not separately digest-pinned.
- Fresh isolated local stack with native Auth, PostgreSQL, PostgREST and gateway; all published ports must be loopback. Local credentials read only from the disposable CLI status output, never logged; use an empty CLI environment and explicit loopback SQL/HTTP destinations. Stop and discard it even on failure.
- Preserve existing W02/R6 checks; W03 Integration is a required dependency of **V4 candidate required checks** on all candidate PRs and pushes. Static negative tests prevent removing its aggregate dependency or invocation.
- Only the original additive migration dependencies relevant to the test run on the local native database. A minimal products/challenge base fixture is necessary because no complete initial production application migration exists. Native Auth tables, session lifecycle, JWT verification, and authorization roles are not replaced with mocks; migrations must pass actual physical-schema and ACL preflight.
- **Deployment blocker discovered by real CI:** the pinned native image's restricted `postgres` installer fails `ALTER FUNCTION ... OWNER TO w03_v3_buyer_writer` (`must be able to SET ROLE`), and warns about native auth-object grants. The test asserts full rollback (no role or catalog RPC) and only then uses the ephemeral image's built-in `supabase_admin` for unchanged migration installation. No cloud role elevation, privileges relaxation or runtime superuser access is proposed. The local admin is also used solely to revoke/restore the synthetic test RPC ACL. A compatible managed-cloud migration execution principal and native Auth grants must be separately reviewed before any staging migration. Green local API assertions cannot clear this blocker.
- No modifications to the 47 accepted migration files, production handler, main branch, remote Supabase DB or functions, mainnet release gate, real receive wallet, signing keys, fee or funding configurations.

## Required assertions

1. Native anonymous login creates real Auth sessions, returns signed claims with exact session UUID/AAL/expiry; a synthetic already-verified TON Proof challenge is consumed by the actual identity binder. Two distinct native actors may share the canonical wallet but not ownership.
2. Actual PostgREST catalog text preserves large unsigned integer precision and candidate RPC access is service-only. Two parallel calls recover one unsigned intent; a different actor using the same wallet gets no authority and no additional row. The writer cannot create a chain order.
3. From an actual loopback HTTP request, invoke the unchanged production order-status handler with the real Supabase client pointed at the isolated local API. Prepared-only is not a chain order. Seed an observer order and invoke the actual S09 binder. Preserve exact uint64 order/product values, actor separation and historical namespace. Invalid JWT, native session, expired or stale proof are rejected.
4. Actual snapshot and handler must not claim finality with progress alone, missing, duplicate or unfinalized receipts. A complete synthetic five-receipt projection is read-only, with no signing or broadcast authority.
5. Prove a concurrent same-expiry reproof waits at a real PostgREST/PG lock and denies the stale HTTP request; revoke local service RPC access to verify fail-closed, with no raw-table fallback; actual native signout rejects old tokens. No unexpected intent/order/receipt mutations.

## Explicit limits and remaining gate

- This is **local native component integration**, not the full Edge Runtime gateway, deployed staging, production physical-schema certification, actual TON Proof signature validation or live-payment acceptance. The purchase handler has an intentional production-origin pin, so the write side uses the actual PostgREST RPC rather than changing that pin or calling it against production. TON getters, transactions, receipt provenance and chain finality are not asserted by synthetic observer fixtures.
- The separate cloud staging project presently lacks the relevant W03 application relations; installing there requires independent approval, isolation and schema review. No cloud staging write has been authorized here.
- Passing this check does not enable public trading. Independent approval for a compatible physical staging migration and full end-to-end staging deployment, followed by safety/release review, remains mandatory; do not bypass existing gates.

Run only through the candidate workflow. The fixture script refuses ordinary local shells and non-candidate runners.
