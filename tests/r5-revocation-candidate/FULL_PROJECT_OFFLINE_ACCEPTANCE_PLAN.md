# R5 full-project offline acceptance plan — NO_GO

Baseline d485cb5cabcc92d966663279e476dbad0aeb8b92, run 50102420933: 2/2 jobs, 16/16 steps, 35 Deno tests, 21 lock races, one assembled HTTP/SQL test, quarantine evidence preservation passed. This plan is not a full-project pass.

## Approved scope for a later dedicated CI candidate
Review exact repository SHA and all commands recursively before execution. No deployment, real service credentials, wallet secrets, signing request, chain transaction (even testnet), purchase or ownership transfer. No production database. Read-only repository token, checkout persist-credentials false, disposable databases, no runtime provider network; dependency download/audit only as separately needed. Do not blindly dispatch historical workflows or merge to main to trigger them.

| Area | Existing source to review | Required evidence |
|---|---|---|
| Frontend | .github/workflows/frontend-build.yml, package.json and lock | clean locked install, full TypeScript/Vite build, safe lint/static checks, all selected offline frontend and release-block tests |
| Contracts | .github/workflows/contracts.yml, contracts/marketplace, scripts/ci-change-scope.mjs | full offline compile and emulator/model regression, no focused test omissions; inspect every command before running |
| Edge functions | gram-payment-functions.yml, manual-product-payment-safety.yml, wallet-identity-audit.yml | Deno type checks, mocked/no-network safety tests, synthetic wallet identity and payment state checks |
| DB/RLS | approved isolated fixture suites in frontend/contracts/wallet-identity workflows plus R5 lab | migration inventory, least privilege, RLS, concurrency, replay, quarantine, backup/restore on isolated database |
| Supply chain | root and contract dependency locks, CI action pins | audit results with severity/disposition, provenance/lock integrity; no silent audit fix |
| Release safety | existing release-block manifests and gates | all eight blockers remain not_verified, unsafe action routes denied, actual runtime checks separately authorized |

The existing Frontend Build and Contracts push triggers do not include r5-w5-identity-only. Do not alter release workflows or dispatch them wholesale. Build a separately reviewed offline-only workflow on this branch, using a positive command allowlist, no deploy credentials, no live chain RPC. Historical testnet/mainnet deployment, payment endpoint smoke, settlement, funding, transfer, signer and other live workflows are explicitly excluded. Any command with ambiguous side effects is excluded until reviewed. Full project results remain pending, not inferred from fast R5 CI. Preserve test counts, failed/skipped cases, dependency findings and exact commit evidence; no production release on CI alone.
