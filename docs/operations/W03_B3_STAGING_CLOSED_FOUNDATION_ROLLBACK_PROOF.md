# W03-B3-Staging-Closed-Foundation-Rollback-Proof — sanitized acceptance

Role A / Issue #19 / 2026-12-20. Approved Staging-only closed-foundation rollback proof, not installation authorization. [PR #51](https://github.com/jill0010/ton-marketplace/pull/51) merged after [mandatory CI 50606892158](https://github.com/jill0010/ton-marketplace/actions/runs/50606892158) 19/19 PASS, candidate `35ba6395c6e55877ecc70c908b0d526425e69494`, [post-merge CI 50607436741](https://github.com/jill0010/ton-marketplace/actions/runs/50607436741) 19/19 PASS. Prior P1 and P2 local/hosted read-only preflight evidence remain in effect. The owner separately approved the bounded one-transaction rollback-only scope, confirmed availability of the accepted encrypted backup and coordinated quiet window. No actual target identifiers, real catalog definitions/digests, credentials, business data, recovery ciphertext, raw receipt or private executor are published here.

## Evidence and result

**P2_CLOSED_FOUNDATION_ROLLBACK_PROOF_PASS / INSTALL_HOLD.** Owner-run V2 hosted Staging rollback proof completed at 2026-12-20 17:59:49 UTC+08, within the authorized window. Role A matched the owner-provided redacted receipt to the reviewed release/candidate and exact group schema, confirmed the frozen payload and read-only postcheck bytes agree with the prior private package, and verified all required flags and three process exits (0/0/0). This is the owner-provided evidence of the actual transaction; the independent Role A postcheck verifies the current protected state, not a separate direct observation of every intermediate command.

| Gate | Result (sanitized) |
|---|---|
| Staging binding and approved backup ciphertext match; local Docker/client self-test | PASS |
| Read-only session settings (4), permission checks (13), quiet/lock guards (2), candidate absence (1), protected category comparisons (17) | 37/37 PASS; 33 required scope checks plus 4 session checks |
| First confirmation for preflight and separate owner confirmation for bounded DDL; in-transaction precheck | PASS |
| Frozen closed candidate: 43 empty tables, 2 new schemas, bounded 133 relation objects and 86 row/array types; 6 native Auth FK references with exactly 12 temporary parent-side internal FK triggers | PASS, scoped structural assertion and semantic comparison (8 categories) |
| Existing protected catalog during creation and after probes; 129 actual read denials across 3 test roles | PASS |
| Explicit rollback, original psql exit and independent new-connection read-only postcheck; temporary client container removal | PASS |
| Role A separate target read-only postcheck **after receipt review**: candidate names/types/routine and new namespaces absent, all 17 protected category fingerprints equal, including ledger, existing roles/ACL, routines, triggers, extension/event scope and original catalog | PASS |

### Earlier HOLDs and resolution boundary

The original 08 execution and 09 diagnosis stopped before attempting DDL (read-only precheck failure, then client exit 1 without SQL diagnosis markers). No root cause is asserted from the insufficient original logs. V2 restored the previous successful P1 client invocation, verified local copied payloads and CLI, added connection / read-only diagnostic markers and bounded error classifications, and required a second operator confirmation. Five audited DDL batches remained byte-identical; missing transaction guard stops before any creation. Eight synthetic no-network script tests (success, CLI failure, client fatal, authentication failure, guard failure, refused confirmation, DDL error and postcheck error) and receipt parsing / integrity verification passed before release. The **actual** V2 owner receipt now records successful client startup, all read-only groups, transaction assertions, rollback and postcheck. The earlier HOLD is resolved for this rehearsal without weakening any guard; it does not prove a particular historical client failure cause.

### Independent review and scope limits

Role A selected only the matched healthy Staging target, verified the private target binding and reused the original pinned postcheck as an explicit read-only transaction. The independent query returned `W03_CLOSED_POSTCHECK_READONLY_PASS`. The candidate and main branches were read back; main remains `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`. No business rows, native Auth data, production configuration, funds, migration ledger writes or real wallet binding were read/modified by Role A; the owner receipt states no COMMIT, cloud migration, business-row read/write, production connection or held binding activation was requested. The rollback proof is scoped to the reviewed catalog inventory; it is not a claim of whole-platform state equivalence, full disaster recovery, real identity-policy activation, external Storage or production readiness. Previous limited logical recovery proof remains limited, including the documented physical Auth column-index gaps and unproven full role/Auth/Storage/physical restore.

## Handoff / remaining gates

- Actual closed-foundation **rollback-only** proof is accepted. The database remains in pre-installation state; do not rerun the private V2 payload or remove its guard. This docs-only PR records evidence only, with prior mandatory CI and source security gates unchanged.
- Next P2 work: reconcile held source provenance and dependency/authorization closure; draft a separately reviewed non-destructive forward installation and rollback/recovery plan based on the now-proven closed candidate. Real Staging commit/install, mutation of migration ledger, root/staff identity/policy activation, S09 wallet binding/settlement or funding configuration require distinct owner approvals, current recovery/quiet/target checks and required security gates. No approval implied by rollback proof.
- P3/P4 native sensitive-role, revocation/concurrency, RLS/PostgREST, R6/S01–S10 and W03 integrated acceptance remain open. No production release or real funds action.

References: [P2 closed rollback preflight](W03_B3_STAGING_CLOSED_FOUNDATION_ROLLBACK_PREFLIGHT.md), [P2 pack](W03_B3_STAGING_APPLICATION_FOUNDATION_PACK.md), [P2 plan](W03_B3_STAGING_APPLICATION_FOUNDATION_PLAN.md). This is one documentation file, reversible by reverting the docs commit; no hosted state changes are created by the PR.
