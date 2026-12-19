# W03-B3-Staging-Foundation — candidate-only foundation

Role A / Issue #19. Frozen input: `186f53bf854f2e0e678f78dbd923a3bf9788ab91` (PR #43 merged to `feature/v4-consolidated`). Candidate baseline CI: [50532588952](https://github.com/jill0010/ton-marketplace/actions/runs/50532588952). This is a source and disposable-runtime review; **not a cloud deployment authorization or full-marketplace database baseline**.

## Source dependency and reconciliation inventory

The manifest `tests/r5-revocation-candidate/w03-staging-foundation-plan.json` enumerates every frozen migration including its version, path, Git blob, SHA-256, reviewed direct predecessors, external prerequisites and disposition. All 45 original migrations shared with main retain their bytes; the two W03 pair files are also untouched. The list classifies 47 versions:

| Disposition | Count | Meaning |
| --- | ---: | --- |
| Local originals | 18 | Reviewed chronological W03/S09 dependency closure on the existing explicitly synthetic two-table base and real native Auth |
| Managed alternative sources | 2 | Exact accepted W03 writer/reader files, rendered by the existing managed renderer as a mutually exclusive local install path; never run both paths |
| Held | 27 | Other modules or missing authoritative prerequisites; neither obsolete nor approved for replay |

The ten previously accepted dependencies remain; eight originals extend the disposable path: currency normalization, S09 settlement attempts/immutability, wallet serialization, payment finality/binding, NFT relisting history, expired preparation replacement, completed-order finality. The original migration files are deliberately not reordered, edited, renamed or marked applied.

The audited current candidate and historical source refs contain incremental alterations and existing-table assumptions. In the sources reviewed, the authoritative original base DDL for `public.products`, `public.ton_proof_challenges`, and legacy Premium tables and administrator predicate has not been recovered. Premium operational dependencies also require separate reconciliation. Refer to `docs/architecture/PRODUCTION_MIGRATION_RECONCILIATION_2026-11-02.md` and the previous W03 migration-compatibility review. The existing test bootstrap supplies two minimal synthetic tables; it is not the original application schema or a deployable substitute.

## Required isolated verification

The existing W03 native job now runs **three** separate disposable native Supabase stacks (legacy, managed, foundation). The new foundation path:
- validates all exact original source bytes and the allowed order, and exercises negative manifest/ledger fixtures;
- requires fresh native Auth and absence of target application objects; probes missing prerequisites and pre-existing target collisions before applying anything, with collision rollback;
- checks the existing synthetic base shape, RLS and keys before applying the 18 originals;
- checks private S09/identity relations, browser ACL denial, service-only RPC execution, empty synthetic ledgers, settlement-attempt immutability trigger and active-only NFT uniqueness; tests sold/delisted history and duplicate rejection in a rolled-back fixture;
- uses the already accepted restricted installer / managed writer-reader renderer, its atomic negative rollback, native Auth ACL fingerprint and full existing native API and concurrency regression suite.

The W02 boundary guard requires the third integration step unconditionally, and the aggregate candidate gate still requires W03. Only GitHub-hosted disposable runners at the allowed candidate refs may invoke the shell runner. No linked project credentials, cloud database, real orders, wallet transactions, or production configuration are used.

## Hosted foundation: NO-GO

Source versions alone do not establish applied bytes, physical object shape, privileges or migration-ledger correctness. Use the offline metadata-only classifier against an operator-provided local JSON array of version/name pairs; it reports counts and **always** requires physical and ledger review. No repair SQL or network operation is generated. Real environment metadata is retained separately under authorized access, never in GitHub artifacts or CI.

Before any separately approved staging deployment: recover and provenance-check the missing initial schema (schema definitions only, no business rows/secrets); compare actual staging schema and ledger, ownership/ACL/RLS, existing objects and versions; reconcile conflicts and held dependencies; specify installer role, transaction/rollback, backup and verification boundaries; re-run an isolated proof of the **actual** recovered schema and obtain explicit approval. Do not apply all 47 migration files blindly, run the synthetic bootstrap remotely, change migration history, or replace existing objects to make replays pass.

References: [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations), [CLI reference](https://supabase.com/docs/reference/cli/introduction). Native verification here is necessary but not sufficient evidence of managed cloud privilege compatibility.

Status: source inventory and candidate verification only; hosted staging and full legacy recovery remain blocked pending independent evidence. No changes to main, production funds, deployment secrets, or live data.
