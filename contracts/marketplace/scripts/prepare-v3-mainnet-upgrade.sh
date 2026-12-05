#!/usr/bin/env bash
# S09: interactive production replacement for immutable V3 Marketplace/Escrow bindings.
# Run reproducible offline comparison and Mainnet account checks BEFORE signing.
set -euo pipefail
cd "$(dirname "$0")/.."

manifest="${S09_UPGRADE_MANIFEST:-}"
if [[ -z "$manifest" || ! -f "$manifest" ]]; then
  echo "BLOCKED: set S09_UPGRADE_MANIFEST to manifest.json from the successful S09 offline Actions artifact." >&2
  exit 1
fi
manifest="$(realpath "$manifest")"
command -v acton >/dev/null || { echo "BLOCKED: Acton CLI is required" >&2; exit 1; }
command -v python3 >/dev/null || { echo "BLOCKED: Python 3 is required" >&2; exit 1; }

revision="$(git rev-parse HEAD)"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "BLOCKED: tracked repository files are modified; do not sign an unpinned candidate." >&2
  exit 1
fi

# Stage PUBLIC deployment inputs from the exact offline manifest. These fields
# cannot authorize a transaction and never contain private keys.
stage="$(mktemp)"
state="$(mktemp)"
codes="$(mktemp)"
verified="$(mktemp)"
trap 'rm -f "$stage" "$state" "$codes" "$verified"' EXIT
python3 - "$manifest" "$revision" > "$stage" <<'PY'
import json, re, sys
manifest=json.load(open(sys.argv[1]))
assert manifest["schema"]=="s09-v3-mainnet-upgrade-candidate-1"
assert manifest["source_commit"]==sys.argv[2]
assert manifest["release_approved"] is False and manifest["offline_only"] is True
values=manifest["inputs"]
assert values["V3_MAINNET_DEPLOYER_ADDRESS"]=="UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-"
assert values["PLATFORM_TREASURY_ADDRESS"]=="UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"
keys=[]
for i in range(3):
    v=values[f"V3_VALIDATOR_{i}_PUBLIC_KEY"]
    assert re.fullmatch(r"[0-9]+",v) and 3<int(v)<2**256
    keys.append(int(v))
assert len(set(keys))==3
nonce=values["V3_MAINNET_DEPLOYMENT_NONCE"]
assert re.fullmatch(r"[0-9]+",nonce) and 0<int(nonce)<2**63-1 and int(nonce)!=20261204
for key in ["V3_MAINNET_DEPLOYER_ADDRESS","PLATFORM_TREASURY_ADDRESS","V3_MAINNET_DEPLOYMENT_NONCE"]+[f"V3_VALIDATOR_{i}_PUBLIC_KEY" for i in range(3)]:
    v=values[key]
    assert re.fullmatch(r"[A-Za-z0-9_-]+",v)
    print(f"{key}={v}")
PY

while IFS= read -r entry; do
  [[ "$entry" =~ ^(V3_MAINNET_DEPLOYER_ADDRESS|PLATFORM_TREASURY_ADDRESS|V3_MAINNET_DEPLOYMENT_NONCE|V3_VALIDATOR_[012]_PUBLIC_KEY)=[A-Za-z0-9_-]+$ ]] || exit 1
  export "$entry"
done < "$stage"

acton build
acton script scripts/s08-f04-stateinit-offline.tolk > "$state"
acton script scripts/s08-f04-code-hashes.tolk > "$codes"
python3 scripts/verify-s09-mainnet-upgrade-candidate.py "$manifest" "$state" "$codes" "$revision" > "$verified"

# Accept only the exact public names from the verifier. Never eval or source an artifact.
while IFS= read -r entry; do
  [[ "$entry" =~ ^(V3_MAINNET_DEPLOYER_ADDRESS|PLATFORM_TREASURY_ADDRESS|V3_MAINNET_DEPLOYMENT_NONCE|V3_VALIDATOR_[012]_PUBLIC_KEY|V3_EXPECTED_(MARKETPLACE|ESCROW|VERIFIER|COORDINATOR)_ADDRESS)=[A-Za-z0-9_-]+$ ]] || {
    echo "BLOCKED: unsafe offline candidate output" >&2; exit 1;
  }
  export "$entry"
done < "$verified"

# No blind redeployment or retry of a partially deployed contract.
python3 - <<'PY'
import json,os,urllib.parse,urllib.request
for role in ("MARKETPLACE","ESCROW","VERIFIER","COORDINATOR"):
    address=os.environ[f"V3_EXPECTED_{role}_ADDRESS"]
    url="https://toncenter.com/api/v2/getAddressInformation?"+urllib.parse.urlencode({"address":address})
    headers={"Accept":"application/json"}
    key=os.environ.get("TONCENTER_MAINNET_API_KEY") or os.environ.get("TONCENTER_API_KEY")
    if key: headers["X-API-Key"]=key
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=20) as response:
        data=json.load(response)
    assert data.get("ok") is True, f"BLOCKED: Mainnet account lookup failed for {role}"
    result=data.get("result") or {}
    status=result.get("state")
    assert status in ("uninitialized","uninit"), f"BLOCKED: {role} already active or unknown ({status})"
    print(f"{role}: new Mainnet account {address}, state={status}")
PY

echo "S09: all four NEW deployment destinations match the pinned manifest."
echo "Original Mainnet Marketplace, Escrow, reserve and settlement services remain unchanged."
echo "This step spends real TON and requires an interactive wallet approval."
read -r -p 'Type DEPLOY NEW S09 MAINNET to begin signing: ' approval
if [[ "$approval" != "DEPLOY NEW S09 MAINNET" ]]; then
  echo "Cancelled without any Mainnet transaction."
  exit 1
fi
export V3_MAINNET_DEPLOY_APPROVED=true
acton script scripts/deploy-v3-mainnet.tolk --net mainnet --tonconnect || {
  echo "BLOCKED: deployment interrupted; inspect all four Mainnet accounts before any retry." >&2
  exit 1
}
echo "S09 replacement deployment submitted; do not enable customer payments before verified bindings and postflight."
