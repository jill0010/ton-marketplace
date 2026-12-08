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
unset UNIFIED_V4_MAINNET_DEPLOY_APPROVED
command -v acton >/dev/null
command -v python3 >/dev/null
command -v node >/dev/null
test -z "$(git status --porcelain --untracked-files=no)"
SOURCE="$(pwd)"
PINNED="$(realpath experiments/single-approval/unified-mainnet-candidate-manifest.txt)"
export UNIFIED_V4_MAINNET_DEPLOYER_ADDRESS='UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-'
export PLATFORM_TREASURY_ADDRESS='UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC'
export UNIFIED_V4_MAINNET_DEPLOYMENT_NONCE=2026120803
for i in 0 1 2; do
  key="V3_VALIDATOR_${i}_PUBLIC_KEY"
  value="$(python3 -c 'import os,re,sys;k=os.environ[sys.argv[1]].strip();n=int(k.removeprefix("0x"),16) if re.fullmatch(r"(?:0x)?[0-9a-fA-F]{64}",k) else int(k,10);assert 3<n<2**256;print(n)' "$key")"
  export "$key=$value"
done
CANDIDATE="$(mktemp -d)"
trap 'rm -rf "$CANDIDATE"' EXIT
node scripts/prepare-single-approval-candidate.mjs "$CANDIDATE" --unified-mainnet-deploy
cd "$CANDIDATE"
acton build
acton script scripts/unified-v4-mainnet-stateinit-offline.tolk > state.log
acton script scripts/unified-v4-mainnet-code-hashes.tolk > code.log
grep '^UNIFIED_V4_MAINNET_' state.log > manifest.txt
grep '^UNIFIED_V4_MAINNET_' code.log >> manifest.txt
cmp "$PINNED" manifest.txt
# Convert ONLY verified offline addresses to Mainnet-friendly encoding.
python3 - <<'PY' > addresses.env
import base64,binascii,re
text=open("manifest.txt").read()
for role in ("MARKETPLACE","ESCROW","VERIFIER","COORDINATOR"):
    value=re.findall(r"^UNIFIED_V4_MAINNET_"+role+r"_ADDRESS: (\S+)$",text,re.M)
    assert len(value)==1
    raw=base64.urlsafe_b64decode(value[0])
    assert len(raw)==36 and raw[:2]==bytes([0x91,0])
    assert binascii.crc_hqx(raw[:34],0)==int.from_bytes(raw[34:],"big")
    canonical=re.findall(r"^UNIFIED_V4_MAINNET_"+role+r"_CANONICAL_STATEINIT_HASH: (\d+)$",text,re.M)
    assert len(canonical)==1 and int(canonical[0])==int.from_bytes(raw[2:34],"big")
    payload=bytes([0x11])+raw[1:34]
    print("UNIFIED_V4_EXPECTED_"+role+"_ADDRESS="+base64.urlsafe_b64encode(payload+binascii.crc_hqx(payload,0).to_bytes(2,"big")).decode())
PY
while IFS= read -r entry; do
  [[ "$entry" =~ ^UNIFIED_V4_EXPECTED_(MARKETPLACE|ESCROW|VERIFIER|COORDINATOR)_ADDRESS=EQ[A-Za-z0-9_-]{46}$ ]] || exit 1
  export "$entry"
done < addresses.env
cat addresses.env
if [[ "$MODE" == "--offline" ]]; then
  echo 'V4 candidate matches archived CI. No wallet or transaction invoked.'
  exit 0
fi
export UNIFIED_V4_MAINNET_NETWORK_GLOBAL_ID=-239
node "$SOURCE/scripts/unified-v4-mainnet-deployment-preflight.mjs" 1 before
echo 'Unified V4 mainnet: 1.45 TON attached in seven separately confirmed messages, plus fees. Customer release and quote key remain disabled.'
read -r -p 'Type DEPLOY UNIFIED V4 MAINNET to request wallet signatures: ' approval
[[ "$approval" == 'DEPLOY UNIFIED V4 MAINNET' ]] || exit 1
export UNIFIED_V4_MAINNET_DEPLOY_APPROVED=true
for stage in 1 2 3 4 5 6 7; do
  export UNIFIED_V4_MAINNET_STAGE="$stage"
  node "$SOURCE/scripts/unified-v4-mainnet-deployment-preflight.mjs" "$stage" before
  echo "Requesting wallet approval for stage $stage of 7"
  if ! acton script scripts/unified-v4-mainnet-deploy.tolk --net mainnet --tonconnect; then
    echo 'Uncertain funded stage; STOP. Do not repeat deployment; reconcile chain state.' >&2
    exit 1
  fi
  verified=false
  for poll in 1 2 3 4 5 6; do
    if node "$SOURCE/scripts/unified-v4-mainnet-deployment-preflight.mjs" "$stage" after; then verified=true; break; fi
    if [[ "$poll" != 6 ]]; then sleep 5; fi
  done
  [[ "$verified" == true ]] || { echo 'Postflight unavailable; STOP. Do not repeat.' >&2; exit 1; }
done
echo 'Unified V4 four active code hashes and three binding getter checks passed. Customer release remains NO_GO.'
