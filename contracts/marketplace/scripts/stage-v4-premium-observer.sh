#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0 || { echo "Run as root"; exit 1; }
cd /opt/ton-marketplace
revision=34717a1da6ee0eead987661036a16c9b18e877ad
git cat-file -e "$revision^{commit}"
config=/etc/ton-v4-premium-observer
target=/opt/ton-v4-premium-observer
unit=ton-v4-premium-observer
test -x /opt/ton-node24/bin/node
if test -e "$config/ready" || systemctl is-active --quiet "$unit.timer" || systemctl is-enabled --quiet "$unit.timer"; then
  echo "Existing released observer; refusing staging overwrite"; exit 1
fi
if ! getent group "$unit" >/dev/null; then groupadd --system "$unit"; fi
if ! id "$unit" >/dev/null 2>&1; then useradd --system --gid "$unit" --no-create-home --shell /usr/sbin/nologin "$unit"; fi
test "$(id -gn "$unit")" = "$unit"
install -d -o root -g "$unit" -m 0750 "$config"
install -d -o root -g root -m 0755 "$target/contracts/marketplace/scripts"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git show "$revision:contracts/marketplace/scripts/v4-premium-observer-trigger.mjs" > "$tmp/trigger.mjs"
git show "$revision:contracts/marketplace/deploy/systemd/$unit.service" | sed 's|/opt/ton-marketplace|/opt/ton-v4-premium-observer|g' > "$tmp/$unit.service"
git show "$revision:contracts/marketplace/deploy/systemd/$unit.timer" > "$tmp/$unit.timer"
/opt/ton-node24/bin/node --check "$tmp/trigger.mjs"
if ! test -e "$config/operator.token"; then
  /opt/ton-node24/bin/node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex")+"\n")' > "$tmp/operator.token"
  install -o root -g "$unit" -m 0640 "$tmp/operator.token" "$config/operator.token"
fi
test ! -L "$config/operator.token"
chown root:"$unit" "$config/operator.token"
chmod 0640 "$config/operator.token"
runuser -u "$unit" -- /opt/ton-node24/bin/node -e 'const s=require("node:fs").readFileSync("/etc/ton-v4-premium-observer/operator.token","utf8").trim();if(!/^[0-9a-f]{64}$/.test(s))process.exit(1)'
printf '%s\n' 'V4_PREMIUM_OBSERVER_ENDPOINT=https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-premium-stablecoin-observer' 'V4_PREMIUM_OBSERVER_TOKEN_FILE=/etc/ton-v4-premium-observer/operator.token' > "$tmp/runtime.env"
install -o root -g root -m 0600 "$tmp/runtime.env" "$config/runtime.env"
install -o root -g root -m 0644 "$tmp/trigger.mjs" "$target/contracts/marketplace/scripts/v4-premium-observer-trigger.mjs"
for kind in service timer; do install -o root -g root -m 0644 "$tmp/$unit.$kind" "/etc/systemd/system/$unit.$kind"; done
systemctl daemon-reload
systemd-analyze verify "/etc/systemd/system/$unit.service" "/etc/systemd/system/$unit.timer"
test ! -e "$config/ready"
if systemctl is-active --quiet "$unit.timer" || systemctl is-enabled --quiet "$unit.timer"; then echo "Unexpected active timer"; exit 1; fi
echo 'PREMIUM_OBSERVER_STAGED=true'
echo 'LOCAL_TOKEN_READY=true'
echo 'TIMER_ENABLED=false'
echo 'TIMER_ACTIVE=false'
echo 'PRODUCTION_CHECKOUT_CHANGED=false'
echo 'SUPABASE_TOKEN_SYNC_REQUIRED=true'
echo 'MAY_BROADCAST=false'
