# R5 batch 4 review-only candidate (NO_GO)

All files are outside deployed source/migration paths. PostgreSQL 17 synthetic fixture only. Session guard is keyed to actor, Supabase session, Telegram ID and identity revision. Candidate issue/consume/revoke/close acquire the same session lock before challenge rows; closed guard never reopens, all matching challenges are revoked, consumed rows retained. Eight real two-connection race tests observe blocking and assert outcomes. ACL fixture models service_role BYPASSRLS and denies clients. No live identities or proof material.

Router accepts only POST and pinned staging origin, four explicit actions, verified binding adapter, rate control and opt-ins. Auth adapter requires cryptographically verified claims from a trusted verifier, not raw JWT decoding; actual Supabase JWT verifier, live-session query, allowlist source and rate adapter remain unimplemented. The close action closes wallet-session guard only, not Telegram/Supabase logout itself. External auth/session termination not using guard lock, login guard provisioning, durable idempotent recovery for unknown issuance, HTTP body bounds, actual role grants/owners/RLS, production consumer inventory, safe rollout and rollback remain release blockers. Frontend request timeout aborts locally, not a guarantee of server cancellation; known challenge can retry under same binding, unknown challenge remains blocked. No durable reload recovery. No deployment, real wallet signature, payments, transactions or ownership transfer. Existing R5 physical checklist remains authoritative. 

Batch 5 review packet: [BATCH5_REVIEW.md](BATCH5_REVIEW.md). All candidates remain un-deployed and NO_GO.

Batch 6: [BATCH6_REVIEW.md](BATCH6_REVIEW.md). No deployment authorized.

Batch 7: [BATCH7_REVIEW.md](BATCH7_REVIEW.md). Actual staging source archive and deployment remain blocked.
