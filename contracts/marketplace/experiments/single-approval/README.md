# Single-approval listing candidate (not a mainnet release)

The deployed V3 contracts have no code-upgrade message. The production sources and addresses are unchanged. This candidate is built in a separate temporary directory by `scripts/prepare-single-approval-candidate.mjs`; the existing Contracts CI runs an isolated Acton emulator test using a real Fragment gift item code and library fixture. No live network or signing is needed.

## Protocol
One TEP-62 transfer sends the NFT to the candidate escrow, with ref payload `0x71b00400` followed by collection address, uint256 index, uint8 kind and coins price. The NFT's authenticated ownership notification proves the seller and the collection/index-derived item address. Escrow persists a pending record (status 7), reserves the NFT, and sends RegisterSingleApprovalV4. Marketplace allocates its own product/query IDs and persists status 1. BindSingleApprovalV4 binds the receipt, Escrow persists status 1 and sends the existing deposit callback. Only that correlated callback activates the product (status 2). RetrySingleApprovalV4 can retry an exact pending registration/callback without a second NFT transfer; the existing market receipt is idempotent.

Candidate opcodes:
| Opcode | Message |
|---|---|
| 0x71b00400 | SingleApprovalPayloadV4 |
| 0x71b00401 | RegisterSingleApprovalV4 |
| 0x71b00402 | BindSingleApprovalV4 |
| 0x71b00403 | RetrySingleApprovalV4 |

The generated candidate deliberately disables legacy PublishProductV2 and CreateEscrowV2. Existing V3 purchase/settlement/refund handlers are retained, not yet requalified on the candidate. The temporary workspace has a different collection storage schema and different code hashes. Test forwarding amount is 0.25 TON; 0.4 TON is attached to the fixture transfer. Neither is a production fee decision.

## Release blockers
The initial candidate tests one real gift transfer, exact sender derivation, rejection of unauthorized registration, and idempotent duplicate receipt. It is not a complete production release. Malformed or underfunded NFT ownership notifications, stale registration rejection and failed-return custody recovery must be handled and tested before any real NFT enters this candidate. Validate official username and number transfers, concurrent listings, message bounces/retries, refund/delist, purchases and end-to-end reserve settlement; verify gas and return of unused funds. Add a separate testnet deployment and frontend/backend ABI adaptation only after emulator tests pass. No migration or redeployment of existing V3 escrow holdings is authorized by this build.

## Second candidate iteration
Permanent Escrow receipt indexes prevent an old registration from creating a phantom listing after delisting or sale. The candidate also handles well-formed ownership notifications whose canonical sender can be authenticated but whose price, collection status, asset kind or funding is unsuitable: record the custody first, then return to the actual previous owner if sufficient execution value is attached; otherwise retain a funded retry path. The return has its own high-bit query namespace, exact NFT excess confirmation and correlated RichBounce recovery. No arbitrary recipient can be selected.

The extended real-item emulator scenario checks normal delisting, historical receipt replay, zero-price return, paused-collection return, underfunded return and relisting at a different price. It does not establish recovery for completely malformed payloads, unknown collections, zero notification value or all bounce schedules. These remain blockers for a live deployment. Candidate gas values are not a production fee schedule.

## Third candidate iteration: purchase and settlement integration

The single-transfer official gift scenario continues from a fresh relist into the existing V3 purchase path, real NFT delivery, seller/platform payouts and coordinator-created reserve vault. It deploys the real verifier with three ephemeral emulator keys and asserts that 2/3 cannot settle, 3/3 settles the 0.2 TON reserve, stale price and duplicate purchase are rejected. The attestation uses synthetic emulator evidence, not a live chain proof. Explicit operating prefunding in the scenario is not a new fee schedule.

This iteration does not change any deployed production source or service. Live testnet configuration, integration of actual chain proof production, recovery of completely malformed/unidentified deposits, and asset-class coverage remain release prerequisites.

## Fourth iteration: isolated Testnet deployment preparation

The candidate generator now creates its own offline StateInit derivation, four-contract deployment and binding scripts, and a single-transfer fixture listing script. It adapts the already-tested V3 3/3 Testnet templates to the new receipt and price storage schemas, uses candidate nonce 20261207 and V4-only approval/pinned-address variables, and verifies the fixture collection via the new read-only `singleApprovalCollectionReadyV4` getter before requesting a seller transfer.

Existing Contracts CI runs deterministic offline derivation and verifies that all three execution scripts compile but fail before wallet access without approval. No live network is selected in CI. The deployment and binding scripts still require a fresh external Testnet account/code-hash preflight, exact candidate addresses, an authorized testnet wallet, and explicit operator approval. The listing script requires a disposable verified testnet fixture and a configured collection; it is not safe for arbitrary mainnet assets. No mainnet addresses or signing keys are used. The live testnet execution and independently verified receipts remain pending. The known malformed/unknown notification recovery limitation remains a mainnet release blocker.

## Live Testnet trade acceptance — 2026-12-07

The existing isolated V4 fixture completed one single-approval listing, one 0.21 TON purchase, NFT delivery, seller/platform payouts, the actual 0.2 TON refund and a 3/3 settlement using the existing single-VPS workers. Historical refund finality was authenticated in Actions run 47807573037. The operator's VPS journal reports three signatures for the same statement, verified quorum and confirmed settlement; independent read-only Testnet API observations show Vault status 3, paid 200000000 and in-flight 0, plus successful settlement and verifier callback transactions. See `testnet-order-1-settlement-acceptance.json`. Subsequent duplicate submission attempts were blocked by the existing order lock. Do not rerun funded workflows or resend the settlement.

This closes the live fixture trade acceptance only. Production V3 is unchanged. Remaining production prerequisites include malformed/unidentified custody recovery, username and number coverage, customer ABI and database/worker integration, and coordinated deployment/rollback with existing V3 holdings preserved. No mainnet release is approved by this record.

## Production integration entry

The V4 customer TEP-62 codec now matches the tested one-transfer ABI, with an exact uint256 index, kind and price. A read-only `v4-testnet-listing-status` action on the existing marketplace-v2-state function discovers allocated product/escrow IDs by NFT and correlates the complete receipt and current owner; it never allows automatic retries or database publication. V3 production requests retain their existing route and binding. No V4 mainnet address, customer wallet send or production release is enabled. The remaining custody recovery and official asset coverage prerequisites still apply. The staged ABI and receipt matcher are tested in existing Contracts CI.

## Production integration and custody recovery preview

The production listing hook and catalog synchronization now have a separately gated V4 path. A committed Mainnet binding is deliberately absent; neither an environment flag nor a client address can activate V4. Existing V3 remains in use. An emulator-only `--recovery-preview` builds a different escrow storage layout, records sufficiently funded malformed or unconfigured ownership notifications by actual message sender and previous owner, and allows only that recorded seller to recover after canonical collection/index/code sender derivation. Existing correlated return and bounce logic is reused. No deployment scripts are produced in this variant. It also requires the original prebound escrow ID in the Marketplace deposit callback. It does not recover zero-forward transfers (no ownership notification), unapproved collections that cannot be authenticated, insufficiently funded notifications, or every possible malformed header; these remain explicit production blockers. No new production contract or wallet transaction is authorized by this preview.

## Mainnet candidate preparation (offline only)

The recovery candidate has a separate `--production-candidate` mode that generates only the two offline Mainnet scripts; the original live Testnet fixture remains unchanged. Contracts CI uses the existing public Mainnet owner, treasury and validator keys, a separate nonce 2026120704, and compares two derivations of the four addresses, canonical StateInit hashes and five code hashes. Network -239 and threshold 3 are explicit. No binding or wallet send is generated. This is a candidate derivation, not approval or proof of deployed identities. The receipt matcher now checks all three kind values with exact identity/price and active states; real official username and number Item executions still need qualification. V3 purchase intents and workers are currently pinned to V3: keep those obligations running and do not route V4 purchases through V3 IDs or replace its configuration in place. A separate verified V4 binding and version-aware checkout, observer, order persistence and settlement routing are still required before opening V4 purchases. Missing or zero-forward ownership notifications and other documented recovery limitations are not closed by offline derivation.

## V4 customer checkout separation

The product page recognizes the V4 metadata before the legacy manual/V3 checkout or seller delist routes. It can request a read-only V4 quote using the existing state function. The quote verifies the committed binding, release flags, exact product/escrow receipt, seller, NFT, price, ownership, asset indexes and absence of an order, then returns the price plus the 0.2 TON reserve. The quote deliberately never authorizes a wallet transaction or creates an intent. V4 binding is still null, so current requests fail closed. Version-aware order observation, immutable intent persistence and remote settlement activation remain to be integrated; V3 service continues unchanged.

## Mainnet purchase and order projection integration

The existing unsigned intent endpoint now accepts an explicit V4 version only against the reviewed V4 binding and all release flags. It checks the catalog's exact contract/product identity and reuses the V4 custody quote. The same existing ledger namespaces its rows by network and contract; no schema migration is required. The indexer and scan endpoint accept an explicitly scoped V4 operator token, and the observer can run separately with a dedicated V4 cursor directory. V3 defaults remain unchanged. V4 order-status reads use the V4 binding and treasury. The V4 binding is still null; there is no deployed or enabled V4 service. V4 payment wallet submission, native finality and remote signer routes are not activated by this change; V4 observer must not run V3 finality or settlement. No new workflow or database write was made during code preparation.

## V4 Mainnet deployment launcher

The candidate manifest is archived from the successful Contracts run 47836735351 (source a7510fe0cfb37df1d7eff30d8ed264f5e2720d40). The `--production-deploy` generator creates the exact same recovery storage and a separate interactive deployment script; CI compares all offline addresses and hashes against the archive and checks the closed deployment branch. `bash scripts/prepare-v4-mainnet-deployment.sh --offline` validates the candidate with the existing three public validator keys; it never accesses a wallet. The separately authorized interactive deployment mode checks all four accounts are uninitialized, pins code hashes and expected addresses, and requires explicit operator confirmation. No release flags or V3 services are changed. Do not deploy until the remaining asset qualification and end-to-end production checkout/settlement integration are ready. This launcher is not an on-chain deployment record.

## V4 customer wallet and order display

The V4 browser now constructs an exact Mainnet wallet envelope only from a V4 server intent with explicit checkout authorization, uses a separate persistent attempt key and polls the contract-scoped order status. The incorrect legacy address in the new-intent response is corrected. The server still returns checkout_enabled:false and the new wallet button is disabled until the production settlement integration is ready. A quote never authorizes payment. The existing remote signer has a wallet-wide lane and immutable attempts keyed by numeric order ID; V4 requires a migration to contract-scoped attempt identity while retaining a single global wallet lane, not a second independent wallet lock. V3 production remains unchanged.

## V4 scoped remote settlement

The shared signer and transport support explicit V4 scope, an independent operator token and exact V4 verifier/marketplace identity. The V4 binding remains null and the release remains closed. The staged SQL in supabase/operations/v4-scoped-wallet-submission.sql keeps old attempts and a single wallet lane, adds a marketplace/order composite identity, and updates legacy preparation/finality lookups. CI runs the SQL on an isolated local PostgreSQL fixture. Before production use, generate a migration with the Supabase CLI and copy the reviewed SQL into it; coordinate migration and signer rollout, do not install a second wallet lane or reset existing attempts. The native V4 settlement/finality worker still requires version-scoped configuration and qualification. No production SQL was applied.

## V4 VPS runtime staging

V4 review and assembly use loopback 8789 and separate service users, config and state; V3 retains 8788. V4 rejects V3 config paths and signing/submission, indexed settlement and progress remain closed pending native finality integration. Service definitions are staged only, not installed or started. The archived candidate address is not a live deployment assertion.

## V4 scoped finality integration

The existing native finality reader selects the archived V4 contract identities, checks the same original transaction and message hashes, and submits version-scoped payment/completion claims through the shared gateway. V4 uses a separate finality token. Candidate discovery/progress are scoped to the exact contract. The staged SQL completion RPC permits only the two pinned contracts and preserves per-contract attempt identity. The V4 immutable production binding remains null and signer/submitter release remains closed. No live proofs, deployment, migration or wallet transaction were performed by this commit. The existing V3 endpoint and default service remain compatible.

## V4 production asset and VPS staging

Run `node contracts/marketplace/scripts/prepare-v3-mainnet-collectible-configuration.mjs --v4-readonly` from the repository root to check the existing official username, anonymous number, and gift reference identities before configuring collections. It does not require deployed V4 Escrow and prohibits --apply. The official username reference also has an offline StateInit/code hash regression using the existing pinned bytecode. Reference verification is not transfer emulation, collection activation or a live release. Only the gift fixture has existing V4 transfer/settlement emulation. The new `python3 contracts/marketplace/deploy/stage-v4-mainnet.py --stage` installs isolated V4 unit definitions, empty review-only state and unique relay tokens, using existing public validator keys only; it refuses existing V4 staging and never creates ready files or starts/enables services. Run only on the intended VPS; V3 remains unchanged. Separate RPC/operator credentials and postdeployment binding remain mandatory.
