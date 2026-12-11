# Private ChannelEscrow V2 Testnet staging and acceptance

Do not replace /opt/ton-marketplace or /opt/freegment-channel-auto, modify the third pilot, deploy SQL, or enable V2 services until the current third refund has been reconciled and the new pilot is explicitly authorized. The following is the isolated deployment design, not evidence of a deployed system.

- Worktree: /opt/freegment-channel-v2, detached reviewed commit on feature/v4-unified; Node 24 and existing Acton version. Build with acton build in contracts/marketplace. Run acton script scripts/channel-v2-code-hash.tolk offline; compare its decimal hash (convert to 64 lowercase hex digits) to the actual single-root code BOC exported from the build. Do not substitute an arbitrary BOC.
- Private root directories: /etc/freegment-channel-v2-pilot and /var/lib/freegment-channel-v2-pilot/<new-order-UUID> (0700); files 0600. Local code.boc and randomly generated recipient-key.hex (32 bytes as 64 hex digits) are per-order. Reuse the existing pinned Supabase CLI and testnet lite client only; no credentials in GitHub or chat.
- Database: review the existing operations scripts in Frontend Build disposable CI order; apply the channel admin additions and V2 scripts only after backup and reconciliation of existing pilot. Never rerun base create-table SQL blindly. Check installed functions before applying operations. The V2 observer requires the current v4-offchain-delivery edge function with exact UUID timeout allowlist and notice settings.
- Create a genuinely new private pilot using the existing verified Telegram identity flow; owner-only enrollment uses the reviewed V2 hash. All three historical pilot IDs are prohibited in the funding CLI. Prepare only when both wallets and runtime are ready: five-minute immutable quote, no replacement after expiry.
- Copy wallets.toml.example locally and configure three distinct profile roles. Buyer/seller profiles must match the exact new order (both local wallet-control attestations, not public TON Connect). Sponsor must match the later policy. Only testnet mnemonic stores; never commit or print them.

    [wallets.channel-v2-testnet-buyer]
    kind = "v5r1"
    workchain = 0
    keys = { mnemonic-env = "CHANNEL_V2_TESTNET_BUYER_MNEMONIC" }

    [wallets.channel-v2-testnet-seller]
    kind = "v5r1"
    workchain = 0
    keys = { mnemonic-env = "CHANNEL_V2_TESTNET_SELLER_MNEMONIC" }

    [wallets.channel-testnet-sponsor]
    kind = "v5r1"
    workchain = 0
    keys = { mnemonic-env = "CHANNEL_TESTNET_SPONSOR_MNEMONIC" }

- Preparation CLI: channel-testnet-v2-payment.mjs enroll/prepare --private-testnet-v2-only <UUID> (enroll additionally takes reviewed hex hash). Inspect funding with channel-testnet-v2-send.mjs inspect <UUID> --inspect-private-testnet-v2 <absolute Acton>. It compares the compiled code, funding body, data, actual wallet profiles and exact durable intent. The output includes recordHash.
- Deploy and fund require independent local approvals. For each separately reviewed step, the private order directory must contain its own deploy-approval.json or fund-approval.json with approved:true, step:"deploy" or "fund", recordHash from inspection and expiresAt (epoch seconds, no later than immutable quote deadline). The sender also requires the exact per-step command authorization flag. Do not create these files for an unapproved transaction. Deploy uses 0.2 testnet TON from seller for storage; fund uses price + 0.2 testnet TON from buyer; both incur actual fees. The root-owned fsynced per-step locks are never removed to retry an uncertain submission.
- Once buyer funding is observed, the existing native verifier must independently admit it via the V2 payment CLI. Indexer/account preflight is not finality. Draft the separate outcome policy (approved:false) only after admission. Review the actual new pilot and exact outcome; root and all three signer-specific policy files must match. The observer and settlement systemd units remain uninstalled/disabled until that explicit approval. Never set CHANNEL_V2_AUTO_RELEASE before acceptance approval.
- End-to-end acceptance: verify deployment, exact buyer payment, verified funded account, Bot delivery/cancellation protection or bilateral split consent, 3/3 native-proof signing, one submission, and original-wallet receipts. Normal settlement, refund and split need distinct new orders; split and refund have real 25-hour minimum. No mainnet or public checkout. Zero-fee zero-cost pilot only. Operating deposit and sponsor attachment are testnet costs outside customer principal; unspent storage balance recovery is not implemented. No claim of actual deployment or successful live transaction.
