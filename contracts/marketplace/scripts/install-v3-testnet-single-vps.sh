#!/usr/bin/env bash
set -euo pipefail
# Provision only. Do not start signers or migrate private keys.
[[ $(id -u) == 0 ]] || { echo "Run as root"; exit 1; }
source /etc/os-release
[[ "$ID" == debian && "$VERSION_ID" == 12 && $(uname -m) == x86_64 ]] || { echo "Debian 12 x86_64 required"; exit 1; }
for i in 0 1 2; do
  u="ton-v3-testnet-signer-$i"
  if ! id "$u" >/dev/null 2>&1; then
    useradd --system --user-group --no-create-home --home-dir "/var/lib/$u" --shell /usr/sbin/nologin "$u"
  fi
  [[ $(id -u "$u") != 0 ]] || exit 1
  install -d -m 0700 -o "$u" -g "$u" "/var/lib/$u"
  install -d -m 0750 -o root -g "$u" "/etc/$u"
done
if ! id ton-v3-testnet-relay >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir /var/lib/ton-v3-testnet-relay --shell /usr/sbin/nologin ton-v3-testnet-relay
fi
install -d -m 0700 -o ton-v3-testnet-relay -g ton-v3-testnet-relay /var/lib/ton-v3-testnet-relay
install -d -m 0750 -o root -g ton-v3-testnet-relay /etc/ton-v3-testnet-relay
echo "Three signer accounts and loopback relay account provisioned; no keys copied, no services started, no transactions."
echo "Single-host deployment is NOT independent device custody."

# Install service definitions without starting or enabling them. Existing
# key/config files are never overwritten. All workers remain review-only.
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
node="$(command -v node)"
[[ "$repo" =~ ^/[a-zA-Z0-9_./-]+$ && "$node" =~ ^/[a-zA-Z0-9_./-]+$ ]] || exit 1
[[ "$("$node" -p 'process.versions.node.split(".")[0]')" == 24 ]] || { echo "Node 24 required"; exit 1; }
u=ton-v3-testnet-settlement
if ! id "$u" >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir "/var/lib/$u" --shell /usr/sbin/nologin "$u"
fi
install -d -m 0700 -o "$u" -g "$u" "/var/lib/$u"
install -d -m 0750 -o root -g "$u" "/etc/$u"
for u in ton-v3-testnet-relay ton-v3-testnet-settlement ton-v3-testnet-signer-{0,1,2}; do
  case "$u" in
    *-relay) script=v3-testnet-signer-relay.mjs; args="";;
    *-settlement) script=v3-testnet-settlement-worker.mjs; args="";;
    *-signer-*) script=v3-testnet-signer-worker.mjs; args="${u##*-}";;
  esac
  unit="/etc/systemd/system/$u.service"
  if [[ -e "$unit" ]]; then echo "Existing unit preserved: $unit"; continue; fi
  cat > "$unit" <<EOF
[Unit]
Description=$u (TON testnet only)
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=$u
Group=$u
WorkingDirectory=$repo
EnvironmentFile=/etc/$u/service.env
ExecStart=$node $repo/contracts/marketplace/scripts/$script $args
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/$u
[Install]
WantedBy=multi-user.target
EOF
  chmod 0644 "$unit"
done
systemctl daemon-reload
echo "Five service definitions installed. No service started; signing and broadcasting remain disabled."
