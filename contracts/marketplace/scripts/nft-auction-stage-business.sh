#!/usr/bin/env bash
# Install only disabled read-only units. Never install or start payment/bot units.
set -euo pipefail
umask 077
[[ "$(id -u)" == 0 && "$(pwd -P)" == /opt/freegment-nft-auction/contracts/marketplace ]]
base=/etc/freegment-nft-auction
[[ -f "$base/pilot-draft/policy.json" && ! -L "$base/pilot-draft/policy.json" && "$(stat -c '%u:%a' "$base/pilot-draft/policy.json")" == 0:600 ]]
/opt/ton-node24/bin/node --input-type=module <<'JS'
import {readFileSync} from "node:fs";
const p=JSON.parse(readFileSync("/etc/freegment-nft-auction/pilot-draft/policy.json"));
if(p.networkGlobalId!==-3||p.fixtureOnly!==true||p.executionApproved!==false||p.approvalExpiresAt!==0)throw Error("Disabled Testnet draft required");
JS
if [[ -e "$base/read-only.env" || -L "$base/read-only.env" ]]; then
 [[ -f "$base/read-only.env" && ! -L "$base/read-only.env" && "$(stat -c '%u:%a' "$base/read-only.env")" == 0:600 ]]
else
 (set -o noclobber; printf '%s\n' 'V4_AUCTION_TESTNET_PROJECTION_ENABLED=false' 'V4_AUCTION_PILOT_REVIEW_ENABLED=false' > "$base/read-only.env")
fi
for u in freegment-nft-auction-business.service freegment-nft-auction-business.timer freegment-nft-auction-observe.timer freegment-nft-auction-execute.timer freegment-nft-auction-broadcast.timer; do
 if systemctl is-active --quiet "$u" || systemctl is-enabled --quiet "$u"; then echo "Existing active or enabled auction unit: $u; stop staging"; exit 1; fi
done
for u in freegment-nft-auction-business.service freegment-nft-auction-business.timer; do
 target="/etc/systemd/system/$u"
 if [[ -e "$target" || -L "$target" ]]; then [[ -f "$target" && ! -L "$target" ]] && cmp -s "ops/systemd/$u" "$target" || { echo "Existing unit differs: $u"; exit 1; }
 else install -o root -g root -m 0644 "ops/systemd/$u" "$target"; fi
done
systemd-analyze verify /etc/systemd/system/freegment-nft-auction-business.service /etc/systemd/system/freegment-nft-auction-business.timer
systemctl daemon-reload
echo "AUCTION_READONLY_UNITS_STAGED=true"
echo "timerStarted=false maySign=false mayBroadcast=false"
