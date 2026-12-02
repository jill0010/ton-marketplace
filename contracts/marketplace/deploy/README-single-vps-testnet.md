# S08 F03: Debian 12 single-VPS testnet service units

These files are **provisioning templates**, not a claim that three devices hold independent keys. On a single VPS, a root compromise can obtain all three seeds. No production sign-off follows from installing these units.

1. From a trusted checkout of the exact reviewed commit, run `sudo bash contracts/marketplace/scripts/install-v3-testnet-single-vps.sh`.
2. Provision three *different* 32-byte signer seeds under `/etc/ton-v3-testnet-signer-N/seed.hex` with ownership `ton-v3-testnet-signer-N` and mode `0400`. Do not put any seed in GitHub, environment files, logs, or shell history.
3. Keep the relay on loopback, with separate relay-admin and three signer tokens. Never expose port 8787 publicly. A separately authenticated HTTPS endpoint or an explicitly configured loopback route is necessary for clients.
4. Place pinned, trusted TON Lite Client binary and checkpoint configuration in each signer's private local proof configuration. **No relay-supplied evidence may be treated as local proof.**
5. **Do not enable any signer units yet.** The current `v3-testnet-signer-client.mjs` requires a per-order independent approval file and schema-2 approval remains blocked. The current `v3-testnet-auto-approval-policy.mjs` intentionally has `maySign:false`; it has not replaced approval. Enabling an unmodified one-shot client as a daemon would restart/fail rather than achieve unattended signing.
6. This stage installs account isolation and service *templates* only. To proceed, implement authenticated state/policy from local evidence, then an idempotent poll-and-sign client, then authenticated assembly and transaction submission. The final transaction must remain testnet-only. A VPS cannot offer independent device custody.

Run units only after those gates are implemented, tested and configured.