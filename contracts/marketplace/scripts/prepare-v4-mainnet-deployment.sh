#!/usr/bin/env bash
# Offline comparison by default. An explicit --deploy and interactive wallet
# confirmation are both required before any real Mainnet transaction.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-}"
if [[ "$MODE" != "--offline" && "$MODE" != "--deploy" ]] || [[ "$#" != 1 ]]; then
  echo 'Usage: bash scripts/prepare-v4-mainnet-deployment.sh --offline|--deploy' >&2
  exit 1
fi
unset V4_MAINNET_DEPLOY_APPROVED
command -v acton >/dev/null
command -v python3 >/dev/null
command -v node >/dev/null
test -z "$(git status --porcelain --untracked-files=no)"
PINNED="$(realpath experiments/single-approval/mainnet-candidate-manifest.txt)"
export V4_MAINNET_DEPLOYER_ADDRESS='UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-'
export PLATFORM_TREASURY_ADDRESS='UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC'
export V4_MAINNET_DEPLOYMENT_NONCE=2026120704
for i in 0 1 2; do
  key="V3_VALIDATOR_${i}_PUBLIC_KEY"
  value="$(python3 -c 'import os,re,sys;k=os.environ[sys.argv[1]].strip();n=int(k.removeprefix("0x"),16) if re.fullmatch(r"(?:0x)?[0-9a-fA-F]{64}",k) else int(k,10);assert 3<n<2**256;print(n)' "$key")"
  export "$key=$value"
done
CANDIDATE="$(mktemp -d)"
trap 'rm -rf "$CANDIDATE"' EXIT
node scripts/prepare-single-approval-candidate.mjs "$CANDIDATE" --production-deploy
cd "$CANDIDATE"
acton build
acton script scripts/v4-mainnet-stateinit-offline.tolk > state.log
acton script scripts/v4-mainnet-code-hashes.tolk > code.log
grep '^V4_MAINNET_' state.log > manifest.txt
grep '^V4_MAINNET_' code.log >> manifest.txt
cmp "$PINNED" manifest.txt
# Convert ONLY verified offline addresses to Mainnet-friendly encoding.
python3 - <<'PY' > addresses.env
import base64,binascii,re
text=open("manifest.txt").read()
for role in ("MARKETPLACE","ESCROW","VERIFIER","COORDINATOR"):
    value=re.findall(r"^V4_MAINNET_"+role+r"_ADDRESS: (\S+)$",text,re.M)
    assert len(value)==1
    raw=base64.urlsafe_b64decode(value[0])
    assert len(raw)==36 and raw[:2]==bytes([0x91,0])
    assert binascii.crc_hqx(raw[:34],0)==int.from_bytes(raw[34:],"big")
    canonical=re.findall(r"^V4_MAINNET_"+role+r"_CANONICAL_STATEINIT_HASH: (\d+)$",text,re.M)
    assert len(canonical)==1 and int(canonical[0])==int.from_bytes(raw[2:34],"big")
    payload=bytes([0x11])+raw[1:34]
    print("V4_EXPECTED_"+role+"_ADDRESS="+base64.urlsafe_b64encode(payload+binascii.crc_hqx(payload,0).to_bytes(2,"big")).decode())
PY
while IFS= read -r entry; do
  [[ "$entry" =~ ^V4_EXPECTED_(MARKETPLACE|ESCROW|VERIFIER|COORDINATOR)_ADDRESS=EQ[A-Za-z0-9_-]{46}$ ]] || exit 1
  export "$entry"
done < addresses.env
cat addresses.env
if [[ "$MODE" == "--offline" ]]; then
  echo 'V4 candidate matches archived CI. No wallet or transaction invoked.'
  exit 0
fi
# Refuse any already-active or unknown destination. No blind retry after interruption.
python3 - <<'PY'
import json,os,urllib.parse,urllib.request
key=os.environ.get("TONCENTER_MAINNET_API_KEY") or os.environ.get("TONCENTER_API_KEY")
for role in ("MARKETPLACE","ESCROW","VERIFIER","COORDINATOR"):
    address=os.environ["V4_EXPECTED_"+role+"_ADDRESS"]
    url="https://toncenter.com/api/v2/getAddressInformation?"+urllib.parse.urlencode({"address":address})
    headers={"Accept":"application/json"}
    if key: headers["X-API-Key"]=key
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=20) as response:
        data=json.load(response)
    assert data.get("ok") is True and data.get("result",{}).get("state") in ("uninitialized","uninit"), "BLOCKED: destination already active or unknown: "+role
PY
echo 'Mainnet deployment transfers 1.45 TON in seven messages, plus wallet/network fees. Collection and customer release remain disabled.'
read -r -p 'Type DEPLOY V4 MAINNET to request wallet signatures: ' approval
[[ "$approval" == 'DEPLOY V4 MAINNET' ]] || exit 1
export V4_MAINNET_DEPLOY_APPROVED=true
acton script scripts/v4-deploy-mainnet.tolk --net mainnet --tonconnect || {
  echo 'Deployment interrupted. Do not retry blindly; inspect all four accounts.' >&2
  exit 1
}
echo 'V4 deployment script completed; independent on-chain postflight and business release remain required.'
