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
echo "Three testnet service accounts provisioned; no keys copied, no services started, no transactions."
echo "Single-host deployment is NOT independent device custody."
