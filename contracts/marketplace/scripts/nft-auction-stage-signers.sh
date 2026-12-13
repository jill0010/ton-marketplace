#!/usr/bin/env bash
# Prepare only the three existing auction signer identities. No services,
# wallet mnemonic, execution approval or transaction. Never overwrite a key.
set -euo pipefail
umask 077
[[ "$(id -u)" == 0 && "$(pwd -P)" == /opt/freegment-nft-auction/contracts/marketplace ]] || { echo "Wrong isolated root directory"; exit 1; }
export PATH=/opt/ton-node24/bin:$PATH
BASE=/etc/freegment-nft-auction/pilot-draft
[[ -d "$BASE" && ! -L "$BASE" && "$(stat -c '%u:%a' "$BASE")" == 0:700 ]]
for f in policy.json signer-0.seed.hex signer-1.seed.hex signer-2.seed.hex; do
  [[ -f "$BASE/$f" && ! -L "$BASE/$f" && "$(stat -c '%u:%a' "$BASE/$f")" == 0:600 ]]
done
node --input-type=module <<'JS'
import {readFileSync} from "node:fs";
import {createPrivateKey,createPublicKey} from "node:crypto";
const base="/etc/freegment-nft-auction/pilot-draft/",p=JSON.parse(readFileSync(base+"policy.json"));
if(p.networkGlobalId!==-3||p.fixtureOnly!==true||p.kind!=="test_fixture"||p.walletMode!=="four-wallet-zero-fee"||p.executionApproved!==false||p.approvalExpiresAt!==0||p.validators?.length!==3||new Set(p.validators).size!==3)throw Error("Disabled Testnet draft required");
for(let i=0;i<3;i++){
 const seed=readFileSync(base+"signer-"+i+".seed.hex","utf8").trim();
 if(!/^[0-9a-f]{64}$/.test(seed))throw Error("Invalid signer seed");
 const key=createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),Buffer.from(seed,"hex")]),format:"der",type:"pkcs8"});
 if(createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex")!==p.validators[i])throw Error("Existing signer key differs");
}
console.log("PINNED_SIGNER_KEYS_MATCH=true");
JS
# Staging previously used umask 077 for npm ci. Root could import packages,
# but separate signer UIDs could not traverse/read them. Keep the secret
# umask and normalize only the installed, root-owned dependency tree.
ROOT=/opt/freegment-nft-auction
node --input-type=module -e 'await import("@ton/core")'
source scripts/nft-auction-runtime-permissions.sh
auction_share_npm_runtime "$ROOT/node_modules"
echo "AUCTION_NPM_RUNTIME_READABLE=true"
for i in 0 1 2; do
  u=freegment-auction-signer-$i
  if ! getent passwd "$u" >/dev/null; then
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$u"
  fi
  uid="$(id -u "$u")"; gid="$(id -g "$u")"
  [[ "$uid" != 0 && "$uid" -lt 1000 && "$(id -G "$u")" == "$gid" && "$(getent passwd "$u" | cut -d: -f7)" == /usr/sbin/nologin ]]
  d=/etc/$u
  if [[ ! -e "$d" && ! -L "$d" ]]; then install -d -o root -g "$gid" -m 0750 "$d"; fi
  [[ -d "$d" && ! -L "$d" && "$(stat -c '%u:%g:%a' "$d")" == "0:$gid:750" ]]
  for f in seed.hex policy.json; do
    src="$BASE/policy.json"; [[ "$f" != seed.hex ]] || src="$BASE/signer-$i.seed.hex"
    if [[ ! -e "$d/$f" && ! -L "$d/$f" ]]; then
      install -o "$uid" -g "$gid" -m 0400 "$src" "$d/$f"
    fi
    [[ -f "$d/$f" && ! -L "$d/$f" && "$(stat -c '%u:%g:%a' "$d/$f")" == "$uid:$gid:400" ]]
    cmp -s "$src" "$d/$f" || { echo "Existing signer file differs; stop without overwrite"; exit 1; }
  done
  runuser -u "$u" -- test -r /opt/ton-lite-client/testnet-global.config.json
  runuser -u "$u" -- test -x /opt/ton-lite-client/lite-client
  runuser -u "$u" -- /opt/ton-node24/bin/node --input-type=module -e 'await import("@ton/core")'
  runuser -u "$u" -- /opt/ton-node24/bin/node scripts/nft-auction-signer.mjs "$i" --check-disabled
  runuser -u "$u" -- test ! -r "$BASE/signer-$i.seed.hex"
  for j in 0 1 2; do
    if [[ "$j" != "$i" ]]; then
      runuser -u "$u" -- test ! -r "/etc/freegment-auction-signer-$j/seed.hex"
    fi
  done
done
echo "THREE_SIGNERS_STAGED=true"
echo "executionApproved=false maySign=false mayBroadcast=false"
