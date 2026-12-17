# R3 final candidate security review

Decision: NO_GO. No live keys, Telegram tokens, ownership transfer or blockchain transaction authorized.

| Batch | Candidate | Verified Contracts run |
|---|---|---|
| A | 949e8c4 | [50025194171](https://github.com/jill0010/ton-marketplace/actions/runs/50025194171) |
| B | f8323b3 | [50026634462](https://github.com/jill0010/ton-marketplace/actions/runs/50026634462) |
| C | 822b163 | [50028194599](https://github.com/jill0010/ton-marketplace/actions/runs/50028194599) |
| D | 57e832e | [50029869789](https://github.com/jill0010/ton-marketplace/actions/runs/50029869789) |
| E | 49f51c1 | [50031562783](https://github.com/jill0010/ton-marketplace/actions/runs/50031562783) |

All five prior candidate runs success. Batch E Core verification 154230379781: 132/132 funding ABI Node tests, four jobs success. Log excerpts:
- 2026-12-17T10:29:43.3586679Z R3 Telegram two observer processes: exact Bot and chat identity, dual signed stable samples, no mutations
- 2026-12-17T10:29:43.3588121Z R3 Telegram journal: duplicate retry, cross-candidate replay and ownership conflict sticky quarantine
- 2026-12-17T10:29:44.4001058Z ℹ tests 132
- 2026-12-17T10:29:44.4001773Z ℹ pass 132

Final candidate binds current lifecycle head/version, exact common review UUID, fresh signed Telegram request and BOTH signed observer packets via dedicated non-executable quoteHash commitment, verified persisted signer transcript (3/3) and exact Telegram journal projection (2/2). Rechecks both snapshots; denies missing evidence, stale head, conflict, overlapping role keys including retired keys, cross-domain observation ID reuse, revoked epoch, mismatched task/party or altered digest. New tests use real fixture Ed25519 signatures, local durable ledgers, positive joint review, revocation/history/recovery, evidence mutation and role overlap. Existing CI suite retains eight-process contention, SIGKILL and partial-response quarantine, authenticated subprocesses and Telegram subprocess tests. Final tests pending; do not claim final success.

## Remaining requirements

- Actual independent signer and governor security domains, live HSM/KMS custody, secure key deletion and authenticated encrypted transport; fixture application-layer auth is not mTLS.
- Independent live Telegram Bot custody and authenticated read-only API evidence. Two same-host fixture processes cannot establish actual channel ownership or human identity.
- Global distributed atomic task claims, revocation and cross-service transaction semantics. Snapshot rechecks are not atomic across all services; a later conflict or revocation can invalidate review. Current adapter does not integrate every standalone worker mode. External trusted current head and active-epoch anti-rollback, global claims across Telegram policy versions and full operator recovery remain missing.
- External immutable archive/restore, native positive chain proof (R2), actual wallet acceptance, production permissions/flags audit, P2.4 funds prerequisites and independent final security review.

All eight blockers in V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json remain not_verified. Candidate CI passing is not production independent custody or actual ownership evidence. No production DB/contract deployment or switches changed. No new transaction, refund, actual delivery or ownership change. R4 candidate only after final CI and archive.
