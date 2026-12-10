# V4 Telegram official login — staged
Use official Telegram OpenID Connect authorization code + S256 PKCE, RS256 issuer/audience/expiry/nonce validation and immutable Telegram numeric id. OIDC subject is stored separately from Bot API numeric id. Existing anonymous Supabase actor and JWT session id bind the one-time challenge; a 5-minute challenge, 12-hour local verified identity, replay rejection, logout invalidation and RLS/service-role-only storage. No phone scope, bot token, password, OTP or Telegram client session collection. Does not bind a wallet yet, grant payment authority or prove channel ownership. Scope openid profile only; notification authorization and Bot API membership checks follow separately. Default off. BotFather > Login Widget: register https://ton-marketplace-cvj.pages.dev and https://ton-marketplace-cvj.pages.dev/telegram-login; obtain Client ID and Client Secret, keep RS256 default. Configure V4_TELEGRAM_CLIENT_ID, V4_TELEGRAM_CLIENT_SECRET in Supabase server Secrets, enable V4_TELEGRAM_LOGIN_ENABLED only after CI, migration, function deployment and frontend sync. Do not paste secrets into chats. Official reference https://core.telegram.org/bots/telegram-login. Real callback/nonce and numeric ID compatibility still require live acceptance. Preserve existing TON and admin auth. No Ads or transaction release changes. Channel design remains repository V4_OFFCHAIN_CHANNEL_DESIGN_2026-12-08.md; later delivery and cancellation rules must be reconciled against latest user decisions before payment deployment.

## Live login acceptance, 2026-12-10
Production frontend f11a831, Frontend Build #1212 passed. User completed official authorization and saw verified username, display name and numeric ID. Independent read-only production SQL: one verified identity, one unexpired identity, verified at 05:25:39.656151 UTC. No personal identifiers copied into repository. Header display and logout menu plus explicit CSS hover are frontend follow-up, still require browser acceptance. No bot membership, channel ownership or payment authorization inferred from login.

## Consolidated production evidence — 2026-12-10, 15:15 UTC+08:00

Status: official Telegram identity login and actual profile-photo rendering accepted in production; final silent callback build passed on both branches, final visual recheck pending. Do not equate a successful build with a completed browser test.

| Change | Commit | GitHub Actions |
|---|---|---|
| Initial live login and independent callback | [f11a831](https://github.com/jill0010/ton-marketplace/commit/f11a83155476d6ca95a802eca503389cdeef3327) | [#1212](https://github.com/jill0010/ton-marketplace/actions/runs/48479058511) — success |
| Official photo URL compatibility | [52f2ebd](https://github.com/jill0010/ton-marketplace/commit/52f2ebd6cfe67f7b818cf867902cc4bac9d5dc31) | [#1222](https://github.com/jill0010/ton-marketplace/actions/runs/48489763236) — success |
| Official authorization popup | [1fda414](https://github.com/jill0010/ton-marketplace/commit/1fda414f69f43413dd37131860f2673b406e1e1a) | [#1224](https://github.com/jill0010/ton-marketplace/actions/runs/48490873764) — success |
| Remove waiting notice and cancel interaction | [6b2e417](https://github.com/jill0010/ton-marketplace/commit/6b2e41789066996ed44a859c3f7bbc8032dc1767) | [#1226](https://github.com/jill0010/ton-marketplace/actions/runs/48491604035) — success |
| Rate-limit handling | [f9fec53](https://github.com/jill0010/ton-marketplace/commit/f9fec535d5b4228a9545b23184632a9d28d851db) | [#1228](https://github.com/jill0010/ton-marketplace/actions/runs/48492131031) — success |
| Stable Connect Telegram label | [f72bca0](https://github.com/jill0010/ton-marketplace/commit/f72bca0c37d6da263f426db69b7de849112cf13a) | [#1230](https://github.com/jill0010/ton-marketplace/actions/runs/48492811956) — success |
| Silent callback development | [57ee647](https://github.com/jill0010/ton-marketplace/commit/57ee6478a7f83df1391b87b5d36b4975123c8eae) | [#1231](https://github.com/jill0010/ton-marketplace/actions/runs/48493522657) — success |
| Silent callback production | [02babdf](https://github.com/jill0010/ton-marketplace/commit/02babdf81015d30eed5c426829a2bc73c0f57490) | [#1232](https://github.com/jill0010/ton-marketplace/actions/runs/48493541935) — success |

### Observed browser and server evidence

- 13:27 UTC+08:00: user screenshot showed successful official login, display name, username and numeric identity. Earlier read-only database verification is recorded above.
- 13:43: screenshot showed the verified username in the top navigation; subsequent updates use the signed profile display name and a bounded circular avatar.
- 14:48: user explicitly confirmed success and supplied a production screenshot showing the actual profile photograph and truncated display name. The signed photo URL compatibility fix was deployed; the evidence establishes rendering, not which particular CDN URL was returned.
- 14:56: user screenshot showed a genuine Telegram authorization window on oauth.telegram.org over the unchanged marketplace page.
- 15:00: repeated login/cancel exposed a misleading generic error. Production function logs recorded CHALLENGE_RATE_LIMIT at 06:59:05.541 UTC. The existing ten-second server-side start restriction remains. The frontend handles this case, removes the normal wait notice, and restores the button on cancellation.
- 15:10: user screenshot showed the marketplace callback page briefly appearing after authorization. The final change bypasses mounting the marketplace UI in the marked OAuth popup and closes it after callback processing. Both final builds succeeded. Final browser confirmation that no marketplace callback content appears remains outstanding; a brief blank window or browser chrome may still appear.

### Configuration and scope

The production v4-telegram-login function was upgraded to V7 in the earlier avatar compatibility deployment. User confirmed V4_TELEGRAM_BOT_TOKEN was configured. Do not record tokens, authorization codes, photo URLs, user IDs, names, or screenshots containing personal information in the repository. No database or backend changes were made for the last popup refinements. Official OIDC verification, PKCE, nonce, state, one-time challenge, session binding and separate TON authentication remain in place. Popup cancellation is a frontend interaction; browser isolation may prevent scripted closure, and it is not proof that a server-side challenge was revoked. The existing 12-hour identity session and five-minute challenge rules remain unchanged. The final browser cancellation, re-login, and silent callback behavior should be confirmed as part of acceptance.

### Handoff

Proceed with the already approved offchain channel design in [V4_OFFCHAIN_CHANNEL_DESIGN_2026-12-08.md](./V4_OFFCHAIN_CHANNEL_DESIGN_2026-12-08.md): channel import, seller creator verification, minimal Bot administrator access, automatic delisting and personal asset management first. Telegram login alone grants neither channel ownership nor wallet/payment authority. Channel trade, escrow, settlement, refund and auction releases are not authorized or completed by this evidence. Existing Premium, Ads and NFT release gates unchanged.
