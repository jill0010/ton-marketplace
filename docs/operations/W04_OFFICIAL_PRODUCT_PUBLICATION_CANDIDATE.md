# W04 Official Product Publication Integration — closed candidate

> 历史 #79 验收方案；所有者在 #23/#80 明确纠偏，独立草稿/库存预约/二次挂牌与人工媒体准入不再是后台产品契约。最终 upload_products/read_listings、GIF/动画来源与内部事务复用见 [纠偏后的集成方案](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)。以下保留 #79 当时验收事实。

2026-12-21 UTC+8 · role A · W04 [#23](https://github.com/jill0010/ton-marketplace/issues/23).
Base `84515f10238338bf524dcb077af3386de377ee89`, merged #78; candidate push 50777426089 19/19.
Only isolated source and tests. Not a deployment script or authority to grant roles.

## Minimal integration path

1. Independent legal review records one canonical asset, approved owner identity (wallet ownership binding or verified Telegram identity), distinct ownership review and sale-right review references, expiry/revocation and approved media reference if needed. No HTTP administrator or verifier may create this record. It is not sufficient to supply a wallet address, public page, observer bot token or self-declared sales mandate. The reviewer intake and its actual authority still require a separate explicit approval and integration; this candidate deliberately has no grant-generation endpoint.
2. Separate trusted backend verifier (`w04-official-ownership.mjs`) starts one private proof attempt, which invalidates the previous positive proof. Its bounded read uses the existing Telemint index and Telegram observer code, no local NFT cache or metadata fallback. Scope and fresh attempt checked again on recording; pending, stale, failed, superseded or previously consumed attempts cannot establish proof. Existing evidence retains reserved/sold/blocked state and cannot switch grants or clear revocation. Proof observation time is the beginning of the provider read; DB requires it within two minutes and limits validity to the lesser of the legal expiry or five minutes. These are conservative candidate freshness defaults, not a guarantee of perpetual ownership; actual provider/clock/network behavior has not been accepted.
3. Root server adopts the existing #78 commercial save and hold transaction. On explicit publish, each draft must be held at the exact version; DB independently checks P3 root step-up/native session, approved scope, ownership freshness, sale authorization, media approval, inventory and four legacy guards. New private immutable catalog row and version CAS transition all items atomically; one failure aborts all. Published reservation cannot be cancelled via the old hold function; no normal seller or paid-order mutation.
4. Management read returns an official-product projection with the same information fields, exact fixed GRAM nano or USDT micro anchor, stable product UUID, state and `checkoutEnabled:false`. Read after expiry/revocation returns unavailable, but does not release inventory. No public catalog grants/routes, no insert into legacy `public.products` (which could accidentally trigger legacy checkout), no payment path. Publish is a substantive DB listing transition **in the closed candidate catalog**, not a public publication or deployment. Editing/delisting/relisting after publication requires future controlled versioning and paid-order interlock, not an automatic cancel.

| Category | Trusted candidate observation | Remaining requirement |
|---|---|---|
| Username | Authorized mainnet collection; initialized NFT, exact SHA-256 Telemint name index, reverse item membership and exact approved owner re-read | Actual ownership binding, independent sale right, current approved collection |
| Phone number | Same, canonical 888 number index | Same |
| Gift | Initialized mainnet collectible, allowlisted collection, reverse membership, exact owner and approved media | NFT gift only; non-NFT gift/unknown collection HOLD |
| Channel | Stable chat ID and public handle both resolve to same channel; observer bot admin and verified seller creator | Actual owner identity/legal transfer authorization; reassess before transfer |
| Group | Same for supergroup | Same |
| Bot | **HOLD**: public metadata, token or getMe do not demonstrate BotFather ownership/legal transfer capability | One separately reviewed ownership/transfer proof channel; no fake fallback |

The two provider adapters are point-in-time trusted-service observations, not independent cryptographic attestations or guaranteed custody. The proof worker and reviewer must be distinct from the admin request; a compromised provider or trusted worker is outside the isolated mock proof. A failed fresh check invalidates older evidence, and grant/media revocation makes the record unavailable. Do not automatically relist, force transfer or alter funds.

## Admin backend contract (for role C; no route mounted)

Server composition `createOfficialProductAdminHandler({pool,auth,allowedOrigins})` wraps the existing authenticated handler; allowed origins are exact server-configured HTTPS origins. POST, bearer verified by configured Supabase Auth; SQL still checks native session and sensitive root. No body actor, role, proof, wallet or checkout switch. Up to 50 distinct canonical keys per transaction. Admin envelope `{success:true,items:[...]}`; safe error codes; no raw provider/SQL data. No mutation automatic retry, including UNKNOWN COMMIT; only exact-key read to reconcile.

- `save_drafts` : `{assetKey,expectedVersion,metadata:{name,description,mediaRef,price:{mode,amount}}}`, expectedVersion=0 for create, exact decimal strings.
- `read_drafts` : `{assetKey}`, missing/draft/held/listed and version/metadata.
- `reserve_listing` / `cancel_reservation` : `{assetKey,expectedVersion}`; cancel restricted to pre-publication.
- `publish_listing` : `{assetKey,expectedVersion}`; returns `{assetKey,version,state:"listed",productId}` after COMMIT only.
- `read_listings` : `{assetKey}`; returns `{assetKey,version,productId,state,product}` where state is listed/unavailable/missing and product is null or sanitized metadata, currency GRAM, deliveryMode manual, checkoutEnabled false.
- Refresh proof is **not** an admin HTTP action. The separate server verifier accepts only an asset key and reads the already approved scope; it never accepts a user-submitted provider result. Scope/attempt changes and proof records are under a separate private NOLOGIN role.

Reuse existing native pool protocol and existing TON cell decoder dependency / Telegram read helpers; actual pinned TLS pool/TON decoder composition, backend service credentials and dedicated login membership are not provisioned or tested on target. Role C can prepare UI against this contract (no change to its live routes/UI in this PR); role B later binds the same public detail shape only after public catalog and purchase gates. Do not route through legacy privileged admin endpoint or service_role. No frontend/CI/package/lock edits.

## Gate, test and rollback

Local checks: PG17.12 existing disposable loopback fixture `PGHOST=127.0.0.1 PGDATABASE=w04_draft_test PGUSER=postgres python tests/w04/postgres-repository.test.py` 48 PASS groups (18 new; actual PostgreSQL, synthetic native authorization and no hosted target). `node --test tests/w04/*.test.mjs` 23/23 (8 new; fake provider/pool/Auth). New SQL tests: distinct ACL, five categories, unsupported Bot, bad scope/time/source/collection, proof refresh preserves stock, missing gift media and late CAS all-or-nothing, disabled collection, root MFA, immutable publication, legacy collision and paid snapshot, sanitized read, revocation, failed/superseded/replay attempt. Existing tests retain actual dual-connection CAS and seller inventory serialization. One isolated freshness fix was revalidated; no actual historical recovery/Auth/P3/P4 replay.

Before any real installation: separately approve a target-scoped dependency/role/trigger/allowlist and minimal recovery review; only fixed forward additive SQL candidates with appropriate transaction and independent postcheck. Test native pool and provider/owner/media intake using synthetic target assets and real authenticated permitted/forbidden identities; no payment or real listing. Avoid historical migrations and never copy original root UID. This candidate does not confer activation authority. Rollback before use: revert this task's Git changes; DB installation not executed. If later installed with data, preserve rows and close route; no blind DROP, stock release, old order mutation or rollback of actual publications. Any actual rollback separately approved.

Next minimum development: complete reviewer/administrator-mediated intake and media binding, server runtime composition plus role C admin UI against the frozen actions; resolve Bot proof separately without blocking other categories; then controlled target integration and public catalog visibility decision. W05/W06/W07 wallet/fee, live price/quote, checkout/receipt before an actual purchase; W09 manual delivery after paid order. No extra paid resources. Real Staging, role activation, actual publication, production and funds remain independently HOLD.
