#!/usr/bin/env bash
# S09: configure existing production NFT Escrow for the verified Desk Calendar gift collection.
# This is an interactive Mainnet administrator action; NEVER run in CI/VPS worker.
# Does not deploy contracts, transfer customer NFTs, purchase or settle orders.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${V3_MAINNET_COLLECTION_CONFIG_APPROVED:-}" != "" ]]; then
  echo "BLOCKED: approval must be collected interactively by this launcher." >&2
  exit 1
fi
command -v acton >/dev/null || { echo "BLOCKED: Acton CLI is required." >&2; exit 1; }
echo 'S09 Mainnet collection configuration (Desk Calendar ONLY)'
echo 'Administrator wallet: EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7'
echo 'Escrow address: EQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvIms'
echo 'Three Mainnet configuration messages may require real TON network fees.'
echo 'Collection: 0:4c71f300665314af55b75fc91d130ddf24c5006961f8f9772613947945f14863'
echo 'No customer NFT transfers, purchases, or settlement messages are sent.'
echo 'Do NOT rerun after partial execution until the on-chain collection state is checked.'
acton build
read -r -p 'Type CONFIGURE GIFTS MAINNET to open the admin wallet: ' consent
if [[ "$consent" != "CONFIGURE GIFTS MAINNET" ]]; then
  echo "Cancelled: no transaction requested"
  exit 1
fi
export V3_MAINNET_COLLECTION_CONFIG_APPROVED=true
export V3_MAINNET_GIFT_ADMIN_WALLET_CONFIRMED=true
acton script scripts/configure-v3-mainnet-gift-collections.tolk --net mainnet --tonconnect || {
  echo 'Configuration interrupted: inspect on-chain state before retrying.' >&2
  exit 1
}
echo 'Submitted; do not open customer listings until on-chain state and DB allowlist are verified.'
