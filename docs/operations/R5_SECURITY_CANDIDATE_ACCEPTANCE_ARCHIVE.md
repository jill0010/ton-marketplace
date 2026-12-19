# R5 seven-batch security candidate acceptance archive — NO_GO

Evidence date: 2026-12-17 UTC. Branch: r5-w5-identity-only. Accepted candidate: ccfeb9d72bfa6a2bc0f913c30043ccc90a3aee60. This is a repository evidence checkpoint, not an independent immutable archive, a live staging deployment, final physical acceptance, or production authorization.

## Actual final candidate CI evidence

[Run 50096834465](https://github.com/jill0010/ton-marketplace/actions/runs/50096834465): completed, success; 1/1 workflow, 2/2 jobs and 14/14 steps succeeded. Job proof 154457643526: Deno 30 passed, 0 failed. Job revocation-lab 154457642847: disposable PostgreSQL 17, six original and eight staging-shaped two-connection lock races; all observed blocking and passed. Selected verified log statements (ANSI removed):
- 2026-12-17T16:08:48.0262461Z — 30 passed | 0 failed.
- 2026-12-17T16:08:55.1036748Z — PASS all six concurrent scenarios and postconditions.
- 2026-12-17T16:08:56.7327504Z — PASS all eight staging-shaped concurrent scenarios.
- 2026-12-17T16:08:56.8015116Z — PASS source-shaped OAuth claim/finish replay, live lookup, single attempt, revoke and exact logout.
- 2026-12-17T16:08:56.8061168Z — PASS forward-only quarantine preserves proof records and disables issuance/consume.

These CI logs do not establish wall-clock physical device timing.

## Scope and consistency review

The comparison from 719ddb5382e42bd177d884d373d5601a1cb18719 to ccfeb9d shows nine changed files: one workflow, one existing proof test and seven files in tests/r5-revocation-candidate. No production entrypoint, app build source or migration was changed by this commit. All seven repository source blob identifiers recorded in BATCH7_REVIEW.md match the accepted candidate tree. They do NOT identify live deployed staging source. The workflow runs only for pushes to the isolated branch, uses read-only repository permission and an ephemeral local PostgreSQL service. The original physical checklist, W5 partial evidence, R4 archive and release blocker manifest are retained unchanged.

Evidence distinctions:
- CORS pinned-origin POST/allowed-header preflight and JSON stream size/timeout were tested with constructed Requests. Not actual gateway or browser network tests. Body timeout does not bound downstream RPC/provider operations.
- OAuth callback wrapper validates format, nonce, allowlist and repeated scope; real cryptographic token exchange/verification remains a trusted adapter port. SQL fixture uses repository-shaped login functions with synthetic auth.sessions, not real Supabase or Telegram.
- Generated synthetic W5 identity proofs and mocked persistence demonstrate HTTP binding and repeat rejection. Separate SQL fixtures demonstrate persistence/locks; they are not a single end-to-end HTTP-to-real-database test.
- Cross-tab candidate seals callbacks on injected browser events; this proves local state handling, not real cross-tab delivery or immediate server revocation. A sessionStorage journal is tab scoped; select and verify a suitable cross-tab signal, and keep server admission authoritative. Sealed pages deliberately lose currentScope, so remote cleanup may remain unconfirmed; recovery needs explicit same-session server confirmation.
- Fourteen lock races test the earlier candidate SQL stages. Final server-admission and OAuth wrappers are added afterward in the workflow; single-attempt behavior and OAuth replay are checked sequentially, not all final-wrapper lock races. Require concurrent issuance, OAuth lifecycle and stale-session tests against the full assembled candidate before deployment.
- Quarantine closes guards, marks challenges revoked, retains proof rows, and revokes specified service RPCs. Its current test verifies issuance/consume permission denial and retained proof existence, not every affected RPC or exact evidence count. Inventory legacy login/issue/read paths, direct writes, role inheritance and other proof consumers; verify complete ACL and all retained rows. No destructive rollback or reactivation of revoked attempts.
- Actual staging source, dependency locks, frontend build and local QR helper are not archived; obtain a separately authorized, sanitized snapshot and compare. No live secrets, real authorization payloads, or user identifiers belong in repository evidence.

## Original R5 physical checklist

The authoritative V4_OFFCHAIN_R5_PHYSICAL_WALLET_ACCEPTANCE.md still records all twelve cases as not_run. This archive does not change those statuses. Existing partial W5 staging observations are recorded in R5_W5_STAGING_PARTIAL_ACCEPTANCE_2026-12-17.md; they do not accept the new candidate.

| ID | Remaining evidence or action |
|---|---|
| R5-01 | Partial desktop QR/W5 evidence on earlier staging; retest approved integrated version and record versions, identity-only approval. |
| R5-02 | iOS Safari universal link and return, same session; pending. |
| R5-03 | Android Chrome universal link and return, same session; pending. |
| R5-04 | Connection/identity-proof rejection; pending. |
| R5-05 | Mainnet or unsupported wallet rejection; pending. |
| R5-06 | Expired old QR/link rejection; prior expired-challenge DB result only, actual device pending. |
| R5-07 | Disconnect or wallet switch during verification; prior normal disconnect only, late callback on device pending. |
| R5-08 | Prior hard reload/reconnect partial evidence; close-tab and approved integrated candidate retest pending. |
| R5-09 | Prior separate browser session evidence; actual cross-tab switch/cleanup and server binding end-to-end pending. Use approved synthetic authorization fixtures for defensive replay regression; do not reuse live authorization material. |
| R5-10 | Network loss/reconnect; pending. |
| R5-11 | Provider disagreement/unavailable; synthetic evidence only, physical scenario pending. |
| R5-12 | Redacted browser/network and wallet approval-history inspection; complete no-payment/signData/broadcast evidence pending. |

Do not request new transactions, wallet funding, payment signatures or ownership transfers. Do not open payment or real trade flags. Actual device work requires separate operator authorization and reviewed identity-only staging integration; if any unsafe approval appears, stop.

## Release decision

All eight exact blockers in V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json remain not_verified:
- native_positive_chain_proof
- independent_live_signer_custody
- independent_telegram_observer_services
- physical_wallet_device_acceptance
- immutable_external_archive_and_restore
- production_permissions_and_runtime_flags
- p2_4_contract_release_prerequisites
- independent_final_security_review

No change to the blocker manifest. Candidate CI PASS, physical R5 incomplete, production NO_GO. No actual environment access, database modification, flag activation, deployment, or transaction in this review. Before any separately approved staging-only integration: obtain sanitized source, review schema and legacy call paths, bind real trusted JWT/OIDC and rate/CAPTCHA adapters, complete browser/bridge integration, rehearse full migration and forward-only quarantine in an isolated clone, run end-to-end synthetic tests, then conduct remaining physical identity-only cases. No production release or merge authorization follows from this archive.
