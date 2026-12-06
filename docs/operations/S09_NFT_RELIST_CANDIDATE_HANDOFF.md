# S09 @svip662 relisting candidate handoff

Candidate only. No live deployment, wallet signing, database mutation, or public checkout approval follows from this document.

## Acceptance and identity preparation

Run existing Marketplace V3 Mainnet Readiness (Read Only) and Mainnet Release StateInit Offline Verification against the same candidate commit. The branch-specific nonce is 2026120622; the resulting manifest must pin that commit, public validator keys, network -239 and the new contract addresses. Do not reuse previous deployment artifacts. Both runs must succeed before any live deployment. Keep existing treasury and validators unless a separately reviewed deployment decision changes them.

## Existing order and new deployment

The sold NFT @svip662 remains indexed in the current immutable Marketplace. Preserve order 1, its catalog row, receipts, reserve vault, and signer/settlement history under the current Marketplace raw address. Never convert an observed or manual exception to cryptographic finality. The currently deployed contract set must remain available for old obligations. Do not use the unused-legacy rebind script on this used deployment. The old service configuration and state cannot be overwritten or reinterpreted as evidence for the new Marketplace.

The candidate changes the Marketplace code; Escrow and Coordinator have immutable Marketplace bindings, and the existing offline preparation calculates a fresh complete set. After candidate verification, use the existing interactive deployment procedure only with the exact approved manifest. Verify all role identities and collection permissions, then stage separately scoped production configuration and preserve old read access. New addresses are not yet known. The pinned frontend/Edge function/worker/verification identities and acceptance allowlist must be updated together, not by changing an environment variable alone. Scope new listing to the existing @svip662 NFT and its new owner UQDTtkpmLDRH_A1i3Au6blmI1g3JQlrKiiPgZ85d-UKk_G17. Keep checkout and automatic broadcasting disabled until the new environment has independently passed postflight.

Apply the relisting migration and publish function together only after deployment compatibility review. New catalog rows must use the actual new Marketplace address and product ID; chain order numbering may restart at 1. Preserve historical sold rows. Verify that the old row is terminal and no pending custody exists before allowing the next listing.

## Evidence

Capture new Marketplace address, NFT address, seller, buyer, product/escrow/order IDs, payment intent and payment transaction, NFT owner/transfer, seller and treasury receipt, reserve refund receipt, signer quorum and final Vault state. Use existing observer and receipt tables keyed by network and Marketplace identity, and do not reuse the old order evidence. A real purchase is an interactive user wallet action; never auto-repeat an uncertain submission. S09 is not complete until the new order is independently reconciled.
