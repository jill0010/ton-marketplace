#!/usr/bin/env bash
# Install/build the isolated source candidate only. Never deploy or start a service.
set -euo pipefail
umask 077
[[ "$(id -u)" == 0 ]] || { echo "Run as root"; exit 1; }
ROOT=/opt/freegment-nft-auction
[[ "$(pwd -P)" == "$ROOT" && "$(git rev-parse --show-toplevel)" == "$ROOT" ]] || { echo "Wrong isolated worktree"; exit 1; }
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "Tracked worktree modified"; exit 1; }
export PATH=/opt/ton-node24/bin:$PATH
NODE="$(command -v node)"
ACTON="$(command -v acton || true)"
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 && -n "$ACTON" && -x "$ACTON" ]] || { echo "Node 24 or Acton missing"; exit 1; }
case "$ACTON" in /*) ;; *) echo "Absolute Acton required"; exit 1;; esac
echo "===== ISOLATED SOURCE ====="
git rev-parse HEAD
node --version
"$ACTON" --version
echo "ACTON_PATH=$ACTON"
for dir in /etc/freegment-nft-auction /var/lib/freegment-nft-auction /var/lib/freegment-nft-auction/candidates /var/lib/freegment-nft-auction/attempts; do
  if [[ -e "$dir" || -L "$dir" ]]; then
    [[ -d "$dir" && ! -L "$dir" && "$(stat -c '%u:%a' "$dir")" == "0:700" ]] || { echo "Unexpected directory ownership/mode: $dir"; exit 1; }
  else
    install -d -m 0700 "$dir"
  fi
done
npm ci --ignore-scripts --no-audit --no-fund
source contracts/marketplace/scripts/nft-auction-runtime-permissions.sh
auction_share_npm_runtime "$ROOT/node_modules"
cd "$ROOT/contracts/marketplace"
node --test scripts/nft-auction-*.test.mjs
"$ACTON" build
echo "===== OFFLINE CODE HASHES ====="
"$ACTON" script scripts/nft-auction-code-hashes.tolk
echo "===== BUILD ARTIFACT PATHS ====="
find build -maxdepth 4 -type f \( -iname '*auction*' -o -iname '*mocknftitem*' \) -print | sort
echo "===== EXISTING LITE CLIENT ====="
for p in /opt/ton-lite-client/lite-client /opt/ton-lite-client/testnet-global.config.json; do
  if [[ -f "$p" && -r "$p" ]]; then echo "AVAILABLE $p"; else echo "MISSING $p"; fi
done
echo "===== AUCTION SERVICES (READ ONLY) ====="
for u in freegment-nft-auction-observe.timer freegment-nft-auction-execute.timer freegment-nft-auction-broadcast.timer; do
  printf '%s: ' "$u"; systemctl is-enabled "$u" 2>/dev/null || true
done
echo "STAGING_READY=true"
echo "mayDeploy=false maySign=false mayBroadcast=false"
