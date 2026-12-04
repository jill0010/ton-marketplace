#!/usr/bin/env bash
# S09: one-command deployment from the existing WSL/Linux Acton environment.
# Only the four authorized contracts and their bindings; no customer trading.
set -euo pipefail
cd "$(dirname "$0")/.."
export V3_MAINNET_DEPLOYER_ADDRESS=UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-
export PLATFORM_TREASURY_ADDRESS=UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC
nonce="$(printenv V3_MAINNET_DEPLOYMENT_NONCE 2>/dev/null || true)"
if [[ -n "$nonce" && "$nonce" != 20261204 ]]; then
  echo "BLOCKED: nonce differs from the archived S09 candidate" >&2; exit 1
fi
export V3_MAINNET_DEPLOYMENT_NONCE=20261204
command -v acton >/dev/null || { echo "Acton CLI is required" >&2; exit 1; }
command -v python3 >/dev/null || { echo "Python 3 is required" >&2; exit 1; }

# The three PUBLIC keys already live in GitHub repository variables.
# Reuse them when gh is authenticated, or use exported local public keys.
for index in 0 1 2; do
  name="V3_VALIDATOR_$(printf '%s' "$index")_PUBLIC_KEY"
  value="$(printenv "$name" 2>/dev/null || true)"
  if [[ -z "$value" ]] && command -v gh >/dev/null; then
    value="$(gh variable get "$name" --repo jill0010/ton-marketplace 2>/dev/null)" || true
  fi
  if [[ -z "$value" ]]; then
    echo "BLOCKED: $name not found. Authenticate GitHub CLI or export that public key." >&2
    exit 1
  fi
  export "$name=$value"
done
normalized="$(python3 - <<'PY'
import os,re,sys
values=[]
for i in range(3):
    key=os.environ['V3_VALIDATOR_%d_PUBLIC_KEY'%i].strip()
    if re.fullmatch(r'(?:0x)?[0-9a-fA-F]{64}',key):
        n=int(key.removeprefix('0x'),16)
    elif re.fullmatch(r'[0-9]+',key):
        n=int(key,10)
    else:
        sys.exit('BLOCKED: invalid validator public key encoding')
    if not (3<n<2**256):
        sys.exit('BLOCKED: invalid validator public key')
    values.append(n)
if len(set(values))!=3:
    sys.exit('BLOCKED: validator public keys must be distinct')
for i,n in enumerate(values):
    print('export V3_VALIDATOR_%d_PUBLIC_KEY=%d'%(i,n))
PY
)" || exit 1
eval "$normalized"

state_log="$(mktemp)"
hash_log="$(mktemp)"
export_log="$(mktemp)"
trap 'rm -f "$state_log" "$hash_log" "$export_log"' EXIT
acton build
acton script scripts/s08-f04-stateinit-offline.tolk | tee "$state_log"
acton script scripts/s08-f04-code-hashes.tolk | tee "$hash_log"
python3 - "$state_log" "$hash_log" > "$export_log" <<'PY'
import base64,binascii,pathlib,re,sys
state=pathlib.Path(sys.argv[1]).read_text()
codes=pathlib.Path(sys.argv[2]).read_text()
expected_state={
 'F04_NETWORK_GLOBAL_ID':'-239',
 'F04_THRESHOLD':'3',
 'F04_RELEASE_GATE':'NO_GO',
 'F04_MARKETPLACE_ADDRESS':'kQC9chsygXr4YaiUPxBns3uvdBY1lP4eB0Zmp-IYHSaM-KSN',
 'F04_ESCROW_ADDRESS':'kQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvDIm',
 'F04_VERIFIER_ADDRESS':'kQBvoIfWSPGFbISEmxNjjm6qANKi__DyQLsleSfYnnTwiHxC',
 'F04_COORDINATOR_ADDRESS':'kQA9cJDiE1zSJUt25RAYPpzXALxtnHFSzwKN3kwtwJBRLhxg',
 'F04_MARKETPLACE_STATEINIT_HASH':'56822347941003988064377720934967431589654160363520844506875107012277278372301',
 'F04_ESCROW_STATEINIT_HASH':'49768246675767815221161304595277379274519564416722188156287046922546993245842',
 'F04_VERIFIER_STATEINIT_HASH':'84651079558735984346368824106147997597989915800928439325905480429170172027704',
 'F04_COORDINATOR_STATEINIT_HASH':'97416839266701238270428771017003463216968249620369135756033836880457577241109'
}
expected_codes={
 'F04_MARKETPLACE_CODE_HASH':'26627352222305905159086835524661221931333597152472415367313533650397962669720',
 'F04_ESCROW_CODE_HASH':'81598614757632845067695927561143533301816638303328283688424659201933137039160',
 'F04_COORDINATOR_CODE_HASH':'44220659510891585772478722253445660487247566930339294759940906561629100657154',
 'F04_VAULT_CODE_HASH':'107625309043853252011306698445185137821770107715334319494179553030855435418703',
 'F04_VERIFIER_CODE_HASH':'48554242493581306809943871609685410612388248846918929602271324865431812983630'
}
for contents,expected in [(state,expected_state),(codes,expected_codes)]:
    for key,value in expected.items():
        matches=re.findall(r'^'+re.escape(key)+r':\s*(\S+)\s*$',contents,re.M)
        if matches!=[value]:
            sys.exit('BLOCKED: offline release candidate mismatch at '+key)
# Turn the archived test-only *display encoding* into a Mainnet-friendly
# encoding of the SAME 32-byte account ID. This does not change any contract.
def mainnet_address(encoded):
    raw=base64.urlsafe_b64decode(encoded+'===')
    if len(raw)!=36 or raw[0]!=0x91 or raw[1]!=0 or binascii.crc_hqx(raw[:34],0)!=int.from_bytes(raw[34:],'big'):
        sys.exit('BLOCKED: invalid archived address')
    payload=bytes([0x11])+raw[1:34]
    return base64.urlsafe_b64encode(payload+binascii.crc_hqx(payload,0).to_bytes(2,'big')).decode().rstrip('=')
for role in ['MARKETPLACE','ESCROW','VERIFIER','COORDINATOR']:
    print('export V3_EXPECTED_%s_ADDRESS=%s'%(role,mainnet_address(expected_state['F04_'+role+'_ADDRESS'])))
PY
# These exports contain only four strictly validated friendly addresses.
while IFS= read -r entry; do
  if [[ ! "$entry" =~ ^export\ V3_EXPECTED_(MARKETPLACE|ESCROW|VERIFIER|COORDINATOR)_ADDRESS=EQ[A-Za-z0-9_-]{46}$ ]]; then
    echo "BLOCKED: invalid Mainnet candidate conversion" >&2; exit 1
  fi
done < "$export_log"
source "$export_log"
echo "S09 offline candidate matched: Mainnet -239, four destinations, and five production code hashes."
echo "Real Mainnet TON will be spent only after your interactive wallet approval."
read -r -p 'Type DEPLOY MAINNET to open wallet signing: ' consent
if [[ "$consent" != "DEPLOY MAINNET" ]]; then
  echo "Cancelled: no transaction sent"; exit 1
fi
export V3_MAINNET_DEPLOY_APPROVED=true
acton script scripts/deploy-v3-mainnet.tolk --net mainnet --tonconnect || {
  echo "Deployment interrupted: inspect on-chain state before ANY retry." >&2
  exit 1
}
