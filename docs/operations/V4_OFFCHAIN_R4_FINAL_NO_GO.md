# R4 final candidate security acceptance — NO_GO

2026-12-17. No payment, trade, transfer, refund, fund migration, real cloud write, or new blockchain transaction. All eight production blockers remain not_verified.

| Batch | Accepted candidate | Contracts run | Funding ABI Node tests |
|---|---|---|---|
| A | f0a523f | [50034781241](https://github.com/jill0010/ton-marketplace/actions/runs/50034781241) | 137/137 |
| B | 3313bee | [50036537930](https://github.com/jill0010/ton-marketplace/actions/runs/50036537930) | 140/140 |
| C | 3b703bb | [50038145782](https://github.com/jill0010/ton-marketplace/actions/runs/50038145782) | 142/142 |

All prior runs succeeded. C Core verification 154253041394 selected log excerpts:
```text
2026-12-17T11:06:49.1511887Z R4 disaster fixture: 17 exact original versions, 13 public + 2 encrypted objects, 2/2 key recovery, primary unavailable
2026-12-17T11:06:49.3695689Z R4 backup fixture: missing/tampered version, invalid checkpoint signature, stale parent and partial copy rejected
2026-12-17T11:06:50.2579411Z ℹ tests 142
2026-12-17T11:06:50.2579924Z ℹ pass 142
2026-12-17T11:06:50.2580106Z ℹ fail 0
```

Final candidate: authenticate backup policy and signed per-operation receipts, compare externally supplied exact original manifest pins and recovery capsule hash with signed checkpoint, verify dual guardian approvals, recover historical fixture key via recognized local vault, require decrypt-only access, replay all exact original versions from backup, close recovered service and recheck checkpoint. Joint tests cover 13 real repository public audit files (28 historical candidate batches and 37 workflow references), 2 synthetic encrypted objects and 2 signed manifests (17 original version mappings), plus the locked capsule and signed checkpoint. Tests exercise primary outage, original key-service closure, newer malicious version, retention lock, wrong original pins, invalid guardian approval, fake vault, stale checkpoint, validly signed wrong capsule, forged receipt, partial restoration and consumed approval. All earlier R4 suites remain registered. Final CI pending; archive only after actual success.

## Production gaps — not waived

The actual repository evidence is selected historical CI references and reports, not full raw logs, customer data or authenticated live transaction evidence. The two WORM providers are in-memory same-process fixtures; object lock, role IDs, signed policy and receipt authority are modeled, not an independently administered real storage account or proven IAM/TLS/KMS. AES-GCM is real cryptography but the synthetic data, wrapping keys and recovery guardians are fixtures; loss of the recovery vault itself loses both shares' wrapping keys. No independent durable key escrow, trusted time, real cross-region outage, physical restore or operational recovery drill. The expected current checkpoint and original pins are supplied out of band; no independent external anchor, global fork prevention or durable approval replay ledger across vault loss. Partial writes remain locked orphans; no resumable production upload. Logical replay maps exact source versions to backup versions, not restoration of original provider IDs. Final adapter cannot prove actual ownership, payment or any live source authenticity. No additional R4 simulation batches requested. After final CI passes, archive R4 candidate evidence and proceed to R5 isolated physical wallet device acceptance. Keep immutable_external_archive_and_restore and all other release blockers not_verified until real independent acceptance.
