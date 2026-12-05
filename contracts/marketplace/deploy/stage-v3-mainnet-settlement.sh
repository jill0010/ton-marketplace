#!/usr/bin/env bash
# S09: stage only. Never start or enable services, sign, or broadcast.
set -euo pipefail
# Create private configuration files before the runtime permission checks.
umask 027
cd /opt/ton-marketplace
test "$(id -u)" -eq 0 || { echo "Run as root" >&2; exit 1; }
test -x /opt/ton-node24/bin/node
for file in \
  contracts/marketplace/scripts/v3-mainnet-signer-relay.mjs \
  contracts/marketplace/scripts/v3-mainnet-settlement-worker.mjs \
  contracts/marketplace/deploy/systemd/ton-v3-mainnet-signer-relay.service \
  contracts/marketplace/deploy/systemd/ton-v3-mainnet-settlement.service; do
  test -f "$file" || { echo "Missing $file" >&2; exit 1; }
done
# Production Mainnet signers must not be running while an immutable
# Marketplace identity is pinned or restaged.
for index in 0 1 2; do
  if systemctl is-active --quiet "ton-v3-mainnet-signer@$index.service"; then
    echo "Refusing to restage Mainnet identity while signer $index is active" >&2
    exit 1
  fi
done
for unit in ton-v3-mainnet-signer-relay ton-v3-mainnet-settlement; do
  if systemctl is-active --quiet "$unit.service"; then
    echo "Refusing to modify an active Mainnet service: $unit" >&2
    exit 1
  fi
done
for account in ton-v3-mainnet-relay ton-v3-mainnet-settlement; do
  if id "$account" >/dev/null 2>&1; then
    test "$(id -u "$account")" != 0
  else
    useradd --system --no-create-home --shell /usr/sbin/nologin "$account"
  fi
done
install -d -o root -g ton-v3-mainnet-relay -m 0750 /etc/ton-v3-mainnet-relay
install -d -o root -g ton-v3-mainnet-settlement -m 0750 /etc/ton-v3-mainnet-settlement
install -d -o ton-v3-mainnet-relay -g ton-v3-mainnet-relay -m 0700 /var/lib/ton-v3-mainnet-relay
install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0700 /var/lib/ton-v3-mainnet-settlement
install -m 0644 contracts/marketplace/deploy/systemd/ton-v3-mainnet-signer-relay.service /etc/systemd/system/ton-v3-mainnet-signer-relay.service
install -m 0644 contracts/marketplace/deploy/systemd/ton-v3-mainnet-settlement.service /etc/systemd/system/ton-v3-mainnet-settlement.service
if test ! -f /etc/ton-v3-mainnet-relay/runtime.env; then
  printf '%s\n' \
    '# Mainnet relay tokens: replace placeholders, do not reuse Testnet secrets' \
    'V3_MAINNET_RELAY_ADMIN_TOKEN=REPLACE_WITH_RANDOM_32_PLUS' \
    'V3_MAINNET_RELAY_SIGNER_0_TOKEN=REPLACE_WITH_DIFFERENT_RANDOM_32_PLUS' \
    'V3_MAINNET_RELAY_SIGNER_1_TOKEN=REPLACE_WITH_DIFFERENT_RANDOM_32_PLUS' \
    'V3_MAINNET_RELAY_SIGNER_2_TOKEN=REPLACE_WITH_DIFFERENT_RANDOM_32_PLUS' \
    > /etc/ton-v3-mainnet-relay/runtime.env
fi
# Reusing a VPS with an already active read-only Mainnet observer is
# supported. This stage step never touches or restarts that observer.
if systemctl is-active --quiet ton-v3-mainnet-observer.service; then
  echo "Preserving active Mainnet order observer (no restart or configuration overwrite)."
fi
if test ! -f /etc/ton-v3-mainnet-settlement/runtime.env; then
  printf '%s\n' \
    '# Must exactly match V3_MAINNET_RELAY_ADMIN_TOKEN' \
    'V3_MAINNET_RELAY_ADMIN_TOKEN=REPLACE_WITH_RANDOM_32_PLUS' \
    '# Optional read-only progress publishing, all three values required together:' \
    '# V3_MAINNET_RECONCILE_URL=https://YOUR_PROJECT.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders' \
    '# V3_MAINNET_SUPABASE_ANON_KEY=REPLACE_WITH_SUPABASE_PUBLIC_KEY' \
    '# V3_MAINNET_RECONCILE_TOKEN_FILE=/etc/ton-v3-mainnet-settlement/reconcile.token' \
    '# Vault read-only recovery: required before any Mainnet settlement submission' \
    '# TONCENTER_MAINNET_API_KEY=REPLACE_WITH_MAINNET_API_KEY' \
    '# Settlement remains disabled until S09 acceptance, production release and Supabase sync are configured' \
    '# V3_MAINNET_S09_ACCEPTANCE_PASSED=false' \
    '# V3_MAINNET_RELEASE_APPROVED=false' \
    '# V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED=false' \
    '# V3_MAINNET_SETTLEMENT_ACTON_BINARY=/absolute/path/to/acton' \
    '# V3_MAINNET_SETTLEMENT_AUTHORIZED_SENDER=0:REPLACE_WITH_PINNED_RAW_ADDRESS' \
    > /etc/ton-v3-mainnet-settlement/runtime.env
fi
if test ! -f /etc/ton-v3-mainnet-settlement/config.json; then
  printf '%s\n' \
    '{"networkGlobalId":-239,"mode":"assemble-only","marketplace":"REPLACE_WITH_PINNED_MAINNET_MARKETPLACE_RAW","owner":"REPLACE_WITH_PINNED_DEPLOYER_RAW","epoch":0,"trustedKeys":[]}' \
    > /etc/ton-v3-mainnet-settlement/config.json
fi
# Upgrade previously staged configuration without overwriting pinned values.
# This script refuses active Mainnet services above; never edit a live signer.
# Missing identities remain unmistakable placeholders until the operator pins
# the real deployed addresses. No wallet key or transaction is read here.
/opt/ton-node24/bin/node --input-type=module <<'NODE'
import {lstatSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
const path='/etc/ton-v3-mainnet-settlement/config.json';
const stat=lstatSync(path);
if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o007)!==0)
  throw Error('Unsafe staged Mainnet settlement configuration');
const config=JSON.parse(readFileSync(path,'utf8'));
if(config.networkGlobalId!==-239||config.mode!=='assemble-only')
  throw Error('Unexpected Mainnet settlement staging network or mode');
if(config.marketplace!=='REPLACE_WITH_PINNED_MAINNET_MARKETPLACE_RAW' &&
   config.marketplace!=='0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40')
  throw Error('Existing Mainnet Marketplace requires isolated migration review; do not reuse old signer policies');

// Exact on-chain replacement identities from the successful S09 deployment.
// Only initialize empty placeholder fields; refuse a conflicting prior Mainnet
// identity rather than silently repointing an already staged signing service.
const pinned={
  marketplace:'0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40',
  owner:'0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503',
};
const placeholders={
  marketplace:'REPLACE_WITH_PINNED_MAINNET_MARKETPLACE_RAW',
  owner:'REPLACE_WITH_PINNED_DEPLOYER_RAW',
};
let updated=false;
for(const [key,expected] of Object.entries(pinned)){
  if(config[key]===undefined||config[key]===placeholders[key]){
    config[key]=expected;updated=true;
  }else if(config[key]!==expected){
    throw Error('S09 Mainnet '+key+' is pinned to a different deployment; refuse automatic migration');
  }
}
if(updated){
  const tmp=path+'.staged-'+process.pid;
  // The stage script restores root:service-group ownership after replacement.
  // Keep staging and atomically replaced files private until then.
  writeFileSync(tmp,JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o640});
  renameSync(tmp,path);
  console.log('Pinned newly deployed S09 Marketplace and deployer in staged Mainnet config; submission remains disabled.');
}
for(const key of ['marketplace','owner']){
  if(typeof config[key]!=='string'||!/^0:[0-9a-f]{64}$/.test(config[key]))
    console.log('Mainnet deployment binding still required: '+key);
}
NODE
if test ! -f /etc/ton-v3-mainnet-relay/public-keys.json; then
  printf '%s\n' '[]' > /etc/ton-v3-mainnet-relay/public-keys.json
fi
for unit in relay settlement; do
  dir="/etc/ton-v3-mainnet-$unit"
  file="$dir/runtime.env"
  group="ton-v3-mainnet-$unit"
  chown "root:$group" "$file"
  chmod 0640 "$file"
done
chown root:ton-v3-mainnet-settlement /etc/ton-v3-mainnet-settlement/config.json
chmod 0640 /etc/ton-v3-mainnet-settlement/config.json
# Keep actual settlement broadcasting disabled by default even if a previous
# operator added a stale approval flag to an existing staged environment.
# This script never overrides established operator approval flags; it only
# creates missing files. Any release is a separate reviewed production step.
# The relay reads its pinned public keys as an unprivileged systemd user.
# Its loader requires mode 0600: root ownership would prevent it reading
# the file, while 0640 would be rejected by the private-file check.
# Keep the token files separately root-managed; never put signer seeds here.
chown ton-v3-mainnet-relay:ton-v3-mainnet-relay /etc/ton-v3-mainnet-relay/public-keys.json
chmod 0600 /etc/ton-v3-mainnet-relay/public-keys.json
systemctl daemon-reload
echo "S09 production relay and assembly units staged. Neither is enabled or running."
echo "Pin the Mainnet Marketplace and authorized owner raw addresses. Per-order Vault addresses are read from Marketplace on chain before settlement."
echo "Configure independently pinned public keys, unique secrets, operator-signed policy and ready markers before activation."
echo "No private signer seeds should ever be placed on this relay/assembly account."
echo "Read-only progress publishing is optional until release; a released worker requires Supabase progress publishing, TONCenter per-order Marketplace/Vault lookups and both production approval flags."
echo "Never enable Mainnet settlement submission before S09 acceptance and on-chain finality checks."
