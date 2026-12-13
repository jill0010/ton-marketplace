#!/usr/bin/env bash
# CI/offline build only. Never change the accepted V1 worktree or use --net.
set -euo pipefail
root="$(pwd)"
test -f "$root/contracts/NFTAuctionV1.tolk"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
git -C "$root/../.." archive HEAD contracts/marketplace | tar -x -C "$work"
project="$work/contracts/marketplace"
if [[ -e "$root/.acton" && ! -e "$project/.acton" ]]; then
  cp -aL "$root/.acton" "$project/.acton"
fi
# Confirm the normal compiled V1 is still the exact accepted Testnet artifact.
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {extractReviewedCode,hashes} from "./scripts/nft-auction-enroll.mjs"; extractReviewedCode(JSON.parse(readFileSync("build/NFTAuctionV1.json","utf8")),hashes.auction); console.log("AUCTION_V1_CODE_UNCHANGED=true")'
node scripts/nft-auction-factory.mjs render-source contracts/NFTAuctionV1.tolk > "$project/contracts/NFTAuctionV1.tolk"
node scripts/nft-auction-factory.mjs render-tests tests/nft-auction-v1.test.tolk > "$project/tests/nft-auction-v1.test.tolk"
(
 cd "$project"
 acton build
 acton script scripts/nft-auction-code-hashes.tolk | tee "$work/candidate-hashes.txt"
 grep -Fx "AUCTION_BUILD_CODE_HASH: 105307454468946451060574038036303898219421397121849574948281664674525612026917" "$work/candidate-hashes.txt"
 acton test --backtrace full
)
echo "AUCTION_MAINNET_LABEL_EMULATION_COMPLETE=true NO_NETWORK_TRANSACTION=true"
