# P3.7 final candidate security report

Decision: NO_GO  
Production verified: false

## Verified baseline

- 1a1c31a: [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49998161895) and [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49998161914), both success.
- 9d3ac70: [Contracts](https://github.com/jill0010/ton-marketplace/actions/runs/49998675857) success; frontend and auction build initially failed due to malformed Mini App JSX.
- 25ee76d: [Frontend Build](https://github.com/jill0010/ton-marketplace/actions/runs/49999471295) and [NFT auction](https://github.com/jill0010/ton-marketplace/actions/runs/49999471501) both success. This is the final candidate baseline.
- Earlier isolated concurrency: 8 conflicting payment attempts quarantined; 9 same-asset contenders yielded one candidate, 8 blocked; 12 cancellation requests yielded 10 reviews and 2 blocked.

## Final regression scope (new tests awaiting CI)

After installation of the isolated operator profile, assert exact effective grants for 15 tables, 23 RPC signatures, 2 sequences and 4 roles (anon, authenticated, service_role, candidate operator). Test no role membership, no operator write to real order/delivery/notice tables, no upstream payment claim. The operator is a trusted append-only metadata boundary, not a cryptographic proof verifier. Existing service role retains upstream write privileges. Production profile has not been changed.

24 independent database sessions race to quarantine 12 distinct synthetic candidates using identical original chain CAS values. Expect 12 accepted quarantines, 12 stale rejections, exactly one chain and order quarantine event per candidate, 36 permanent transaction/message claims retained, no new candidate or notification on quarantined orders. No real payment/trade authority. Earlier cancellation and asset races remain enabled.

Cross-module integration uses real archive hashing and ephemeral Ed25519 signature verification, mocked RPC responses, separate isolated SQL regression. Copy archive to separate private local directory, delete original, restore, recover candidate, simulate notice, corrupt restored copy, quarantine and verify original backup remains intact. Not a true WORM store or positive native chain replay. Mini App wallet is in-memory connection only; static guard denies send/sign/session restoration calls.

## Mandatory outstanding production blockers

| Blocker | Status | Acceptance evidence required |
|---|---|---|
| native_positive_chain_proof | NOT VERIFIED | Authenticated exact native testnet transaction, historical account transition, current state and complete independent proof replay |
| independent_live_signer_custody | NOT VERIFIED | Independently provisioned signer services, protected keys, quorum and failure drill |
| independent_telegram_observer_services | NOT VERIFIED | Two independently administered read-only observers and authenticated exact ownership observations |
| physical_wallet_device_acceptance | NOT VERIFIED | Real device session/proof acceptance with isolated testnet policy; no real payment authorized |
| immutable_external_archive_and_restore | NOT VERIFIED | External retention-locked storage, separate credentials, recovery drill and independent manifest anchor |
| production_permissions_and_runtime_flags | NOT VERIFIED | Read-only audit of deployed roles, RLS, environment flags, all legacy and current runtime entrypoints |
| p2_4_contract_release_prerequisites | NOT VERIFIED | Independent prerequisite contract release acceptance |
| independent_final_security_review | NOT VERIFIED | Independent review, incident response and explicit release approval |

No CI outcome can unlock payments or production release. This report is not independent certification. Native replay candidate still uses read-only network proof queries and externally supplied original signed inputs/locators; full offline replay remains unverified. Direct insertion by trusted operator and upstream service remains a risk. External WORM not configured. No production DB migration, real transaction, actual delivery, notification or refund performed. Real payment and trade remain disabled by design and user instruction; production runtime flags have not been independently read.
