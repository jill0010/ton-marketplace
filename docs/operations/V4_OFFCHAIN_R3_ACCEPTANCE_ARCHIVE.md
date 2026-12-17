# R3 candidate acceptance archive

2026-12-17 — feature/v4-unified. Candidate CI PASS; production NO_GO. Accepted code [7b4758024bde19615b814f2c28eea885a9f8ff79](https://github.com/jill0010/ton-marketplace/commit/7b4758024bde19615b814f2c28eea885a9f8ff79).

| Batch | Commit | Verified run | Scope |
|---|---|---|---|
| A | [949e8c4](https://github.com/jill0010/ton-marketplace/commit/949e8c48c74a5d1a30336056d2262e3d4ac26ff1) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50025194171) | isolated signer processes |
| B | [f8323b3](https://github.com/jill0010/ton-marketplace/commit/f8323b31d02413e95c58922dff2b55b20997fc61) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50026634462) | mutual authentication |
| C | [822b163](https://github.com/jill0010/ton-marketplace/commit/822b16392d7805fa4bcd0e3ff95f964d110155c3) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50028194599) | shared ledger and crash recovery |
| D | [57e832e](https://github.com/jill0010/ton-marketplace/commit/57e832e3b55bc8a4df4084c587b3eae887ce4e2a) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50029869789) | key lifecycle |
| E | [49f51c1](https://github.com/jill0010/ton-marketplace/commit/49f51c1b01c9c4b3228aa965481aa7fda77f74de) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50031562783) | Telegram observer pair |
| final | [7b47580](https://github.com/jill0010/ton-marketplace/commit/7b4758024bde19615b814f2c28eea885a9f8ff79) | [Success](https://github.com/jill0010/ton-marketplace/actions/runs/50033010955) | joint review |

All final workflow jobs succeeded. Selected original Core verification log excerpts:

```text
2026-12-17T10:37:38.6177217Z R3 final: durable 3/3 signer and 2/2 observer exact commitment, revocation and conflict denied
2026-12-17T10:37:38.8546532Z ✔ R3 final persisted 3/3 and dual Telegram signatures bind same review, exact evidence and current epoch; revocation and conflict stop review (902.053349ms)
2026-12-17T10:37:38.8564705Z ✔ final rejects valid signatures under overlapping observer role and incomplete or damaged journals (230.490463ms)
2026-12-17T10:37:38.8733301Z R3 eight-process contention: one reservation; killed process claim retained
2026-12-17T10:37:39.2095359Z R3 lifecycle: rotation/revocation/recovery, stale key denial, historical evidence retained
2026-12-17T10:37:39.2528343Z R3 Telegram journal: duplicate retry, cross-candidate replay and ownership conflict sticky quarantine
2026-12-17T10:37:40.4790771Z ℹ tests 134
2026-12-17T10:37:40.4791457Z ℹ pass 134
```

Same-host ephemeral fixture keys, signed IPC, local fsynced journals, fixture governance and two simulated Telegram reads do not establish independent live custody, live ownership, authenticated encrypted transport, cross-host atomic revocation or actual settlement authority. See [final report](https://github.com/jill0010/ton-marketplace/blob/7b4758024bde19615b814f2c28eea885a9f8ff79/docs/operations/V4_OFFCHAIN_R3_FINAL_NO_GO.md). All eight [release blockers](https://github.com/jill0010/ton-marketplace/blob/7b4758024bde19615b814f2c28eea885a9f8ff79/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json) remain not_verified. No actual payment, trade, ownership transfer, refund or production deployment. Archive indexes runs and selected logs; not external immutable storage. R4 isolated candidate only.
