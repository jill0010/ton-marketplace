# W04 independent HTTPS wallet-control capture (candidate, not deployed)

This small static entry does **not** activate an administrator. It has no
Supabase SDK, native Auth input, database/API writer, service-role key, router,
production asset, wallet restoration, signing key, or transfer request. It
uses the existing locked @tonconnect/sdk 5.1.2; the owner-local activation
executor (not yet signed or delivered) remains the only authority. The capture
page validates the challenge signature and exact shape, but **does not verify
the wallet cryptography** or grant authority. The original reviewed private
adapter must do that against the actual bound native AAL2/TOTP session.

## Integration contract (no real signing or deployment in this candidate)

1. Before any capture, the separately approved owner-local executable must
   verify the new signed single-attempt permit, candidate, target, preimage,
   expiry and exclusive attempt rules; use the existing dedicated identity
   for native Auth and MFA privately. The user must not enter authentication
   secrets or session JWTs into this page.
2. A future separately reviewed build binds the exact approved HTTPS origin,
   target ref **SHA-256**, Ed25519 raw public key (32 bytes, canonical base64,
   same pinned trusted permit signer), and one reviewed wallet transport.
   Only the source config file is supplied through W04_CAPTURE_CONFIG_FILE.
   No build defaults, no production domains, no secrets or actual identity in
   the build. Config is public-only; no owner wallet address in the static app.
3. After the private executor authenticates the unique real intent, it may
   generate a signed *projection* of the same private intent. The projection
   is UTF-8 JSON with exactly eight fields: scope
   W04_TARGET_ROOT_ACTIVATION_CAPTURE, origin, targetSha256 (hash of exact
   target ref), permitId, nonce, wallet (raw workchain 0), issuedAt, expiresAt.
   The latter six values must match the authenticated private intent (target
   ref represented solely by its hash). Expiry at most 300 seconds, not an
   extension of the original permit. The outer JSON has only payload
   (canonical base64 of those exact UTF-8 bytes) and signature (canonical
   base64 of the Ed25519 signature over the decoded payload bytes). Private
   actor/session/claims are not present in the projection. Signing is NOT
   implemented by this static app, and the previous UNSIGNED_HOLD JSON is not
   accepted.
4. Open the exact approved root HTTPS URL on a trusted device, with no query,
   fragment, iframe or redirected origin. Choose the signed private challenge
   file. The page checks exact signature, target digest, origin, scope and
   time before lazy loading the SDK. Choose the single approved wallet
   transport: injected JS bridge (browser wallet / in-wallet browser), or
   approved HTTPS universal link and its exact HTTPS bridge (same-device
   flow). This deliberately avoids wallet discovery and QR/third-party
   services. An actual wallet and bridge must be selected and checked before
   deployment approval; do not put an unknown origin or extension into a real
   config. Standard TON Connect request contains only ton_addr + ton_proof.
   No transfer, payment or blockchain message is authorized.
5. The page screens expected wallet, network -239, nonce, domain, timestamp,
   signature shape and StateInit. If valid, it allows **one** local download
   in the original verifier wire format (address, network, optional
   public_key, proof). No proof upload or server-side storage. The page
   cannot label this as cryptographically verified. Copy the file privately
   to the owner-local executor, not to chat, Git or a network service.
   Telemetry disabled, protocol state uses in-memory storage, no restore.
   This SDK logs raw request/response in debug paths; the capture-only
   document disables console sinks before importing it. Use generic status.
   Browser lock is page-lifetime only: actual replay protection must be
   enforced by the signed executor's exclusive attempt marker, nonce, native
   session, expiry and single DB transaction. Cancel, failure, unknown or
   expiry is HOLD; do not generate a second challenge or replay old permit.
6. The original verifier (not the legacy HTTP handler) and target Auth
   adapter must receive the private intent + verified native bearer + raw
   wallet response directly in owner-local memory. Verify real signature,
   StateInit/public key/domain/network/nonce/time/wallet; do not trust the
   file or UI readiness message. Never upload raw proof or private material.
   Finish within the signed maintenance/proof windows, use independent
   readback and sanitized receipt only. Actual LOGIN/deploy/business/funds
   remain outside the activation permission.

## Build and tests (synthetic only)

Root package/lock are unchanged; normal Vite app/Mini App config is unchanged.
`npm ci --ignore-scripts --no-audit --no-fund` then
`node --test tests/w04/proof-capture.test.mjs` exercises signature, scope,
origin, time, wallet and result format, one local attempt and hosting header contract.
This six-test gate requires no npm install and remains in the existing required
CI tests/w04/*.test.mjs glob. After locked npm ci, run
`node --test scripts/w04-proof-capture/build.test.mjs` for the separate dedicated
artifact build (one test). The first PR CI correctly failed because the build
test was incorrectly placed in the pre-install glob; split without altering
any required CI, new commit runs normal checks, no historical re-run.
Optional manual isolated browser smoke:
`W04_FIXTURE_CHROMIUM=/path/to/chromium python3 tests/w04/proof-capture-browser-smoke.py`
(Playwright + Chromium local tools; not new production dependencies).
Fixture uses synthetic signed challenge and wallet extension + route
interception, no real Auth/TON/backend/Internet or valid wallet proof. Test
runs actual locked SDK and checks one download, no transaction/restore,
no sensitive console output, wrong URL HOLD.

Only after separate reviewed hosting/origin/wallet and build approval:
`W04_CAPTURE_CONFIG_FILE=<owner-approved-public-config> node scripts/w04-proof-capture/build.mjs`.
Config shape: origin, targetSha256, publicKey, walletSource ({jsBridgeKey} or
{universalLink,bridgeUrl}); output is a fresh empty scripts/w04-proof-capture/dist,
never ordinary dist; no publish command. Build fails closed if config absent or
output not empty. Signer config/pin and actual build manifest/hash must be
fixed and checked by owner-local signed executor. The artifacts include a
same-origin manifest and neutral icon, standalone code/assets, and _headers.
The approved host must enforce/read back equivalent CSP (only self and the
specific bridge if applicable), no-store, no framing, no referrer and no
indexing; serve wallet manifest/icon publicly by HTTPS without login or
redirects; no third-party analytics/inline code or actual admin site. Restrict
operator access separately if compatible with manifest retrieval. The signed challenge file and private intent are never put in the capture-page
URL or uploaded to the host. For a remote wallet, the standard TON Connect
wallet link necessarily carries the nonce (not actor/session, signed permit or
private credentials); use only the separately approved wallet/bridge. Cloudflare-style _headers is a
candidate, not evidence of deployed enforcement. No hosting selected, actual
build/signature/wallet test/deployment/role activation or postacceptance
performed. If the wallet only supports desktop QR or a different transport,
stop and separately review that compatibility instead of broadening this
entry in production.
