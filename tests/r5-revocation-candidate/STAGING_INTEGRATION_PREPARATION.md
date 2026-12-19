# R5 actual staging integration preparation — NO_GO

## Read-only deployed source inventory
Staging Edge Function v4-telegram-login, version 10, ACTIVE, verify_jwt true, import map enabled. Deployment-reported bundle SHA-256: b1bf41b8247b4fbea99d188afadf1749c578ecb09950dc61e90727969e404922. Compared exact text returned by the source retrieval API with repository baseline fb5d0d438cb006eb571ea8a7514029ceff449405. No database query, runtime flag value read, secret read, or environment mutation in this check.

| Deployed file | Text comparison with repository |
|---|---|
| index.ts | differs; separate staging adaptation |
| pkce.ts | exact match, e63d38787ae8a8766640c79f39d08f815de74897 |
| test-wallet-proof.ts | exact match, cfc83d9ad33809b81970e585e633c3efdf654ec2 |
| test-wallet-account.ts | exact match, 70e59ae6745a5233b0ef4ab8bba574165ac66391 |
| test-wallet-layout.ts | exact match, c8dc191d283b117952dd1aa20a7c6328fece15af |
| photo-url.ts | exact match, ab23f5aedbba33db40dcb9e78046b7f7ca47d693 |
| deno.json | deployed-specific import map; no corresponding file at same repository path |

The entrypoint contains the existing testWalletProofAction and staging-origin setting, but does not reference the candidate revoke, close-session, issue or state RPCs. Literal false safety flags in source are not independent evidence of current runtime behavior. The five matching files are reproducible by their pinned repository blobs. Raw staging entrypoint and import map are deliberately NOT copied to this public repository; archive in a separately approved private location after manual redaction. No tokens, session data, proof payloads, QR, wallet addresses, allowlist values or deployment credentials in this report. Deployment bundle digest is API-reported, not a locally recomputed checksum. The exact local static frontend, dependency lock, server and QR helper remain unavailable for comparison.

## Full-assembly rehearsal (new CI pending)
Seven additional two-connection scenarios use the assembled source-shaped OAuth, session guard and admission SQL: two simultaneous issues; rollback of issue; verify/logout in both orders; logout before callback finish; fresh identity revision before stale logout; duplicate OAuth finish. The fixture uses synthetic identities and localhost PostgreSQL only. Observe actual lock wait rather than sleeps alone. Snapshot exact proof, challenge and guard rows before quarantine; compare after, excluding only intended revocation/closure timestamps, and check eleven named RPC grants for three roles. This is not a live schema clone and does not prove legacy service paths disabled, broad role inheritance or real backup restore. Require an authorized isolated clone, migration owner/ACL/consumer inventory, all legacy paths gated, stop/drain and forward-only quarantine with retained tombstones before actual deployment.

## Integration plan
- Keep staged entrypoint separate from the repository's production-oriented handler. Pin independent staging origin/manifest, JWT issuer, allowed actions and exact deployment project. The existing production-manifest TonConnect adapter must not be used unchanged. Keep identity-only testnet, ephemeral SDK storage, 110-second connection deadline and 240-second display lifetime, no transaction/signData method.
- Actual server adapter must verify JWT and live auth session, bind exact Telegram identity revision, complete validated OAuth callback with atomic candidate finish, close guard before logout, enforce rate/CAPTCHA and reject all payment/ownership actions. No real OAuth exchange or wallet operation performed here.
- Server-first missing-journal recovery candidate uses current scope, exclusive coordination, bounded status/close requests and independent closed-state read. Seal local display before recovery. This is not DOM wiring. A sessionStorage marker does not notify other tabs; implement a separate same-origin signal containing no secrets, real browser Web Locks/event tests and page lifecycle integration. Server admission remains authoritative. No automatic restore, no payment.
- Actual source archive, real adapters, frontend build and reviewed migration plan remain blockers. All eight original release blockers remain not_verified.

## Twelve device acceptance instructions — not executed here
Preflight: separately authorize the reviewed staging-only integrated version, verify pinned manifest, testnet -3 and approved existing active test wallet, flags explicitly off for payments, transactions, ownership. Never fund a wallet for this exercise. Record redacted device/OS/browser/wallet versions, commit, UTC timestamps, result and failure reason. Identity-only connection approval only. Stop if fee, payment, transfer, arbitrary signing, mainnet or seed request appears.

| ID | Operator procedure after authorization | Expected evidence |
|---|---|---|
| R5-01 | Windows Chrome/Edge, generate local QR and scan with mobile wallet | Testnet identity only, server confirmation |
| R5-02 | iOS Safari open universal link and return | Same browser identity/session, proof only |
| R5-03 | Android Chrome open universal link and return | Same browser identity/session, proof only |
| R5-04 | Reject connection or identity proof | No verified status, no payment |
| R5-05 | Select unsupported/mainnet wallet; do not authorize any payment | Rejected, no mainnet login mutation |
| R5-06 | Allow QR to expire, attempt old connection only | Expired connection rejected, fresh challenge needed |
| R5-07 | Disconnect during verification | Local status cleared, late callback rejected, server closure confirmed separately |
| R5-08 | Reload, close tab and reopen, reconnect after confirmed recovery | No restored proof, fresh challenge |
| R5-09 | Use two authorized isolated browser sessions/tabs | Stale state sealed, server admission/binding isolated; synthetic fixtures for replay only |
| R5-10 | Interrupt network during identity verification, reconnect | Unconfirmed state closed, no automatic authorization |
| R5-11 | Use approved synthetic provider failure fixture, no live provider manipulation | Fail closed on disagreement/unavailability |
| R5-12 | Inspect redacted wallet approval history and browser/network evidence | No payment/signData/broadcast requests, no sensitive logs |

Original R5 matrix remains unchanged (12 not_run); prior partial W5 evidence is not acceptance of this version. No deployment, real payment, new transactions, payment signature, or ownership transfer. Production NO_GO.
