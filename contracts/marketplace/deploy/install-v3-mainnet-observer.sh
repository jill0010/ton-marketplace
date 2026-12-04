#!/usr/bin/env bash
# S09: config + dry-run only. Explicitly does not start, enable or authorize Mainnet trading.
set -euo pipefail
cd /opt/ton-marketplace
test "$(id -u)" -eq 0 || { echo 'Run as root' >&2; exit 1; }
test -f /opt/ton-marketplace/contracts/marketplace/scripts/v3-mainnet-order-reconciliation-worker.mjs
test -x /opt/ton-node24/bin/node
systemctl cat ton-v3-testnet-settlement >/dev/null 2>&1 || true
if id ton-v3-mainnet-observer >/dev/null 2>&1; then
  test "$(id -u ton-v3-mainnet-observer)" != 0
else
  useradd --system --no-create-home --shell /usr/sbin/nologin ton-v3-mainnet-observer
fi
if systemctl is-active --quiet ton-v3-mainnet-observer.service; then
  echo "Existing Mainnet observer active; refusing to modify its configuration." >&2
  exit 1
fi
install -d -o root -g ton-v3-mainnet-observer -m 0750 /etc/ton-v3-mainnet-observer
install -m 0644 contracts/marketplace/deploy/systemd/ton-v3-mainnet-observer.service /etc/systemd/system/ton-v3-mainnet-observer.service
if test ! -f /etc/ton-v3-mainnet-observer/runtime.env; then
  printf '%s\n' '# Fill values before running the read-only observer. No settlement key belongs here.'     'V3_MAINNET_RECONCILE_URL=https://YOUR_PROJECT.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders'     'V3_MAINNET_SUPABASE_ANON_KEY=REPLACE_WITH_SUPABASE_PUBLIC_KEY'     'V3_MAINNET_RECONCILE_TOKEN_FILE=/etc/ton-v3-mainnet-observer/token'     > /etc/ton-v3-mainnet-observer/runtime.env
fi
chmod 0640 /etc/ton-v3-mainnet-observer/runtime.env
chown root:ton-v3-mainnet-observer /etc/ton-v3-mainnet-observer/runtime.env
systemctl daemon-reload
if systemctl is-active --quiet ton-v3-mainnet-observer.service; then
  echo "Existing Mainnet observer active; refusing to change its running state." >&2
  exit 1
fi
echo "S09 observer service staged but NOT enabled or started."
echo "Configure Supabase migration/functions/secrets, runtime.env, private token file and /etc/ton-v3-mainnet-observer/ready before activating."
