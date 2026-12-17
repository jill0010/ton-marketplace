# R1 final candidate funds safety report

Decision: NO_GO. Production verified: false.

Verified phase baselines (each exact commit's Contracts run completed successfully):
- A b3264e6: https://github.com/jill0010/ton-marketplace/actions/runs/50003469877 — rejected liability preservation, unknown funds, conservation.
- B 3f39dcc: https://github.com/jill0010/ton-marketplace/actions/runs/50005162901 — dual fixture signatures, private durable journal, cross-asset replay.
- C f63ae29: https://github.com/jill0010/ton-marketplace/actions/runs/50006537196 — normalized fee debit and operating reserve model, micro-inbound emulator tests.
- D 71ef044: https://github.com/jill0010/ton-marketplace/actions/runs/50008279299 — exact synthetic account BOC, winner allocation, blocked reopening, batch replay.

Final candidate adds same-snapshot integration of signed inventory, persistent journal, fee reserve and winner review; detects conflicts and cross-module decision-evidence reuse, rejects stale signature and mismatched account pin, requires new closing account after any later fee events. Regression uses synthetic serialized account, two ephemeral Ed25519 keys, actual private file journal, exhausted return and unknown gross, seven/eight reserve ticks, conflict quarantine and 128-order accounting/batch boundary. New tests awaiting CI. No executable migration, payout, reopening or deployment; original ChannelAdmissionV1 unchanged.

## Remaining P2.4 funds-safety requirements

1. Authenticated complete native trace inventory, actual fee normalization, live chain/storage fee bounds and durable operating funding. Synthetic thresholds are not proven production bounds; unsolicited messages and rent can still erode actual custody.
2. Exhausted liabilities: independently reviewed versioned recovery/migration preserving original payer and exact deficit; no arbitrary sweep or fourth send in the current contract.
3. Unclassified funds: authenticated gross-to-net reconciliation and independently funded safe recovery; never inferred platform revenue.
4. Winner settlement and asset reopening: actual payout/finality, protected rejected liabilities, original recipient ownership and authorization, independently verified costs, canonical registry continuity, reviewed migration/contract code. Current review is not executable.
5. Cross-asset/operation claims: externally anchored persistent distributed ledger with atomic finality/CAS and crash/rollback recovery. Local journal and batch checks are not a unified production claim store; final review rereads but is not an atomic authorization transaction.
6. Real independent review, live signer custody and production least privilege.

All eight blockers in V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json remain not_verified, including p2_4_contract_release_prerequisites. R1 CI success cannot close that blocker. No production flags or database were accessed; real payment/trade remain disabled by candidate design and instruction. No transactions, actual notifications or refunds executed. R2 may proceed only after final candidate CI passes; R1 production requirements remain open and must not be bypassed.
