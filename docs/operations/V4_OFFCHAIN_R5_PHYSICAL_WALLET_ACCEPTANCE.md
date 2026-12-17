# R5 A — real device acceptance preparation (NO_GO)

R4 archive 34addfa7d1b9a860655186f84ad031f0ca4dc317; R4 final 7c4540f Contracts 50039552838 success (144/144 Node tests, four jobs). No new R4 simulation batches. R5 readiness only; actual physical devices must be operated by an authorized human. No request for payment signature, no transaction, Telegram ownership mutation, production DB migration, or flag activation.

Existing isolated TonConnect SDK 5.1.2 adapter uses separate ephemeral storage and explicit TESTNET (-3) Tonkeeper bridge, canonical V4R2 TON Proof bound to freegment.com and server challenge, two testnet account GET observations, default-off authenticated test proof route. Do not weaken mainnet login. R5 adds conservative 110-second connection deadline, 240-second UI verified display lifetime, one proof verification per attempt, rejection of account/network change, stale callback, repeated proof and expired callback; clear/seal storage on close, no SDK restore, reconnect requires a fresh server challenge. Local continuity compares actor, JWT session_id and Telegram identity before/after proof; server remains authoritative. No payment authorization. Real wallet may not support V4R2 or testnet bridge, and actual browser SDK behavior remains unverified.

Desktop: the existing DEV-only panel generates a proof-only Tonkeeper universal link. The link validator pins origin/path/manifest, v2 client ID and exact ton_addr + ton_proof items; rejects embedded wire request. For a desktop QR, use optional local script scripts/r5-local-wallet-qr.py with Python and qrcode installed (install dependency before the exercise; script makes no network calls, reads hidden input and renders in terminal). Copy link locally (right-click existing wallet link), paste into helper, scan promptly with physical test wallet, clear clipboard and terminal, never share link/QR or use remote QR websites. QR not embedded in the web panel; mobile uses existing universal link. Verify screen shows connection / identity proof only; reject any transaction, fee, transfer, arbitrary signature, seed export or mainnet prompt. TonConnect spec: https://github.com/ton-blockchain/ton-connect/blob/main/spec/deeplinks.md and https://docs.ton.org/applications/ton-connect/how-to/ton-proof.

## Device prerequisites and stop conditions

- Dedicated isolated non-production test environment with authorized Telegram account, test proof endpoint explicitly configured by operator only, disposable testnet V4R2 wallet already active (no new funding transaction), reachable approved manifest and testnet account readers. No production flag change. If challenge is disabled or test wallet inactive, stop and record blocked. No seed phrase/private key, production token, access token, complete QR/deep link or proof in logs.
- Confirm frontend commit, SDK version, OS/browser/wallet version, test environment identity and backend flags (redacted), testnet chain -3, no transaction requests. Physical screenshots must redact address, QR/link, session and payload. Record timestamps and result, not secret values.
- TonConnect connection may use an identity-only TON Proof signature; this is not a payment signature. If any payment/transfer approval appears, cancel immediately.

| ID | Actual device scenario | Expected | Status |
|---|---|---|---|
| R5-01 | Windows Chrome/Edge desktop + physical mobile Tonkeeper QR | connect testnet, verify identity only | not_run |
| R5-02 | iOS Safari + wallet universal link, return to browser | same session, testnet proof only | not_run |
| R5-03 | Android Chrome + wallet universal link, return | same session, testnet proof only | not_run |
| R5-04 | Reject connection/TON Proof | no verified state, no payment | not_run |
| R5-05 | Select mainnet or unsupported wallet | reject, no mainnet login mutation | not_run |
| R5-06 | Let QR/link expire; scan old code | no verified state, fresh challenge required | not_run |
| R5-07 | Disconnect or switch wallet during verification | clear status, no late success | not_run |
| R5-08 | Close tab, reload or reconnect | no automatic restore; fresh proof | not_run |
| R5-09 | Switch Telegram/Supabase session, two tabs | stale result rejected, server session proof binding | not_run |
| R5-10 | Network loss during verification and reconnect | no verified state after failed/expired proof; new challenge | not_run |
| R5-11 | Testnet providers disagree or unavailable | fail closed | not_run |
| R5-12 | Inspect browser/network and wallet approval history | zero payment/signData/broadcast calls, no secret logs | not_run |

CI tests source-level and synthetic session transitions, not physical tests, actual QR scan, manifest fetch, actual bridge connectivity, actual wallet proof or real device compatibility. Optional QR dependency and terminal rendering require local operator verification. No claim of completed R5 physical acceptance. All eight blockers remain not_verified. Next R5: operator performs actual isolated device checklist and collects redacted acceptance evidence; address only observed defects. No actual device or deployment access from this task.
