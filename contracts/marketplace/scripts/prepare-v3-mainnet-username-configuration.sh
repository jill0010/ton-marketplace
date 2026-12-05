#!/usr/bin/env bash
# S09: interactive administrator configuration for the official Telegram Usernames collection.
# Does not deploy contracts or transfer, buy, or settle NFTs. Not for CI or VPS workers.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n "${V3_MAINNET_COLLECTION_CONFIG_APPROVED:-}" || -n "${V3_MAINNET_USERNAME_ADMIN_WALLET_CONFIRMED:-}" ]]; then
  echo "BLOCKED: Mainnet approval must be collected interactively by this launcher." >&2
  exit 1
fi
[[ -t 0 ]] || { echo "BLOCKED: interactive terminal required." >&2; exit 1; }
command -v acton >/dev/null || { echo "BLOCKED: Acton CLI is required." >&2; exit 1; }
echo 'S09 MAINNET Telegram Usernames collection configuration'
echo 'Admin wallet: EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7'
echo 'Marketplace: EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v'
echo 'Escrow: EQCH1C23MbPRF4rWq5UG2ZoJsIBVF_fs4ULil_SxRcLPUgJx'
echo 'Collection: 0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2'
echo 'Reference item: @svip662 (0:9a01b92584248000031a91c5d8ea606328b0a59dbfe4c3df3068af18806627be)'
echo 'The script submits three real Mainnet admin messages, each with 0.05 TON attached, plus network fees.'
echo 'It does NOT list @svip662, transfer its NFT, send a purchase, or enable settlement.'
echo 'Do NOT retry after a partial execution until the on-chain collection state is verified.'
acton build
read -r -p 'Type CONFIGURE USERNAMES MAINNET to request admin wallet signatures: ' consent
if [[ "$consent" != 'CONFIGURE USERNAMES MAINNET' ]]; then
  echo 'Cancelled; no configuration transaction requested.'
  exit 1
fi
export V3_MAINNET_COLLECTION_CONFIG_APPROVED=true
export V3_MAINNET_USERNAME_ADMIN_WALLET_CONFIRMED=true
acton script scripts/configure-v3-mainnet-username-collection.tolk --net mainnet --tonconnect || {
  echo 'Configuration interrupted. Inspect on-chain state before retrying; never blindly replay.' >&2
  exit 1
}
echo 'Admin script completed; independently verify persistent collection status and item code before enabling listings.'
