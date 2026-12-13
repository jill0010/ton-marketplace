#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$(id -u)" == 0 ]]
source "$(dirname "$0")/nft-auction-runtime-permissions.sh"
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT
chmod 0755 "$d"
mkdir -p "$d/node_modules/@ton/core"
printf '%s\n' '{"name":"@ton/core","type":"module","exports":"./index.js"}' > "$d/node_modules/@ton/core/package.json"
echo 'export const marker = 1;' > "$d/node_modules/@ton/core/index.js"
echo 'private fixture' > "$d/secret"
ln -s "$d/secret" "$d/node_modules/external-link"
echo 'import {marker} from "@ton/core"; if(marker!==1)process.exit(1);' > "$d/check.mjs"
chmod 0644 "$d/check.mjs"
NODE="$(command -v node)"
if runuser -u nobody -- "$NODE" "$d/check.mjs" >/dev/null 2>&1; then
  echo "Expected initial permission rejection"; exit 1
fi
auction_share_npm_runtime "$d/node_modules"
runuser -u nobody -- "$NODE" "$d/check.mjs"
runuser -u nobody -- test ! -w "$d/node_modules/@ton/core"
runuser -u nobody -- test ! -w "$d/node_modules/@ton/core/index.js"
runuser -u nobody -- test ! -r "$d/secret"
[[ "$(stat -c %a "$d/secret")" == 600 ]]
echo "AUCTION_NONROOT_IMPORT_REGRESSION_PASSED=true"
