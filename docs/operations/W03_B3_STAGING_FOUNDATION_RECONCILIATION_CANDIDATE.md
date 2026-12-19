# W03-B3-Staging-Foundation-Reconciliation — candidate only

Role A / Issue #19. Base `f44e07638c4e96b063927c72a081bf489ca95e84` (PR #44), [post-merge CI 50535049947](https://github.com/jill0010/ton-marketplace/actions/runs/50535049947). All 47 original migrations and their original dispositions remain frozen. This task does not approve cloud deployment or reconstruct an invented pre-migration schema.

## Source provenance

- Paginated all 864 unique commits returned by the candidate's GitHub commit-history query filtered to `supabase` (eight full pages and 64 entries on page nine; page ten empty). The earliest returned source commit, [1e3f4c2](https://github.com/jill0010/ton-marketplace/tree/1e3f4c213dc9e5ae6edd4591ef09292db4f80a70), contained two migration files: obsolete NFT listing alteration and Telegram collection allowlist; the existing legacy product table was assumed. This is an indexed-history enumeration, not a claim that every patch in all unreachable Git objects was examined.
- Inspected the earliest tree and historical trees `master@34e0325`, `architecture/unified-trading-v1@18d5ab2`, `feature/marketplace-v2-purchase-settlement@dc6a9b8`, and `r5-w5-identity-only@0907a22`. Reviewed source candidates: [identity schema draft](../architecture/IDENTITY_AND_TRADING_SCHEMA_DRAFT.sql) is explicitly a design, [canonical identity bootstrap](../../supabase/tests/canonical-wallet-identity-bootstrap.sql) a test fixture, [legacy root fixture](../../supabase/operations/v4-admin-center-legacy-root.fixture.sql) a disposable skeleton, [historic migration reconciliation](../architecture/PRODUCTION_MIGRATION_RECONCILIATION_2026-11-02.md) an operational record. The current candidate's existing native bootstrap is also synthetic. None establishes the exact original application baseline or original operational authorization policy.
- The old initial product, proof and Premium schema remains a provenance gap. Current environment metadata, even if collected under separate owner authorization, describes a later physical state, not the pre-migration DDL. Do not derive a hosted install script by stripping later columns, inventing historical policies, or pretending that a design/fixture is an authoritative backup.

## Physical evidence and ledger reconciliation

`tests/r5-revocation-candidate/w03-reconciliation-catalog.sql` is a fixed-scope SELECT-only system-catalog query (no application table reads, no credentials, no changes, no live RPC invocation). It describes relation kind, owner, RLS/FORCE RLS, column type/nullability/identity/default fingerprints, constraint and index validity/definition fingerprints, policies and trigger fingerprints, browser/service effective table and column privileges, scoped function signatures, security-definer flags and EXECUTE permissions. Expressions are represented by digests, not raw literals. It does not collect function bodies, complete role membership, row state, secret material, database-wide settings or deployment readiness. Catalog digests are conservative drift indicators and can depend on representation/search path or role identity; a match is not equivalence or authorization.

`w03-reconciliation.py compare <local-reference-json> <operator-observed-json> [version-name-ledger-json]` compares materialized snapshots offline, including missing/extra objects, changed types, keys, policies, role ACLs and function signatures. It validates the fixed scope and record shape, rejects duplicate JSON keys and missing access evidence, and reports metadata drift without emitting migration/repair SQL. The prior frozen ledger classifier remains independent: version/name equality does not establish applied bytes or physical state. Even exact equality returns **BLOCKED_PROVENANCE_PHYSICAL_LEDGER_AND_APPROVAL_REQUIRED**. Keep operator snapshots and findings private; do not upload them to CI, GitHub, or PR comments.

## Mandatory disposable rehearsal

Extend only the third (foundation) mode of the previously required native runner. After the accepted 18 source migrations and RLS/relisting checks, rehearse the following six original held manual-order migrations in one local transaction, validated against the existing 47-source manifest and dependency order:

- 20261105152707 delivery audit
- 20261105152737 delivery audit status correction
- 20261105153253 checkout snapshot
- 20261105153317 one active order
- 20261109010000 automatic expiry remains disabled
- 20261109020000 verified-payment atomic confirmation

This tests a dependency chain on an explicitly synthetic minimal product/proof base, not a hosted repair or release of these held versions. The runner captures catalog before/after, checks the historical order/log and service-only invoker RPC shape, then introduces a temporary missing column, missing uniqueness index, policy/RLS change, browser table and RPC grant drift in a rollback-only local transaction. The classifier must detect the changes, and a fresh snapshot after rollback must equal the pre-probe snapshot. Only the synthetic fixture reference for existing source-defined manual and legacy objects may be recorded in the test log; no native Auth shape, actual rows, keys, cloud evidence, or project identifiers. The already accepted managed writer/reader installation and existing Auth/API/concurrency regressions still run afterwards. The legacy and managed runner modes, W02 gate, R6 and all previous checks remain unchanged.

## Deployment boundary / decision

**NO-GO for hosted migration** until an authoritative schema-only baseline or an independently reviewed forward-only reconciliation plan for the current physical state is approved. Exact source-to-ledger reconciliation, present-object checks, permission/ownership and full legacy dependencies (including Premium operational SQL) must be resolved without destructive replacement, disabling security, data copies, or fabricated ledger history. Separately approved staging installation must prove the actual schema and permissions, verified backup and restoration strategy, atomic failure and application acceptance. No staging or production migration or configuration change is a part of this PR. Rollback this candidate change by reverting its test/doc commit; no schema or runtime deployment is associated with it.

Reference: [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations), [schema-only and history preservation guidance](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
