#!/usr/bin/env bash
# V4 isolated deployment: public inputs only, interactive TonConnect.
# Default is offline verification. Never source this file.
set -euo pipefail
cd "$(dirname "$0")/.."
unset V3_MAINNET_DEPLOY_APPROVED
mode="${1:---preflight}"
[[ "$#" -le 1 && ( "$mode" == "--preflight" || "$mode" == "--deploy" ) ]] || { echo "Usage: bash scripts/prepare-v4-mainnet-tonconnect.sh [--preflight|--deploy]"; exit 2; }
command -v acton >/dev/null
command -v python3 >/dev/null
git diff --quiet HEAD -- contracts scripts wrappers Acton.toml deploy/v4-mainnet-candidate.json || { echo "BLOCKED: tracked local changes"; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
python3 - "$tmp/inputs.env" <<'PY'
import json, pathlib, re, sys, subprocess, base64, binascii
m=json.loads(pathlib.Path("deploy/v4-mainnet-candidate.json").read_text())
assert m["schema"]=="v4-mainnet-deployment-preparation-1" and m["network_global_id"]==-239
assert m["offline_only"] is True and m["release_approved"] is False
assert m["may_sign"] is False and m["may_broadcast"] is False
assert m["contract_source_commit"]=="db1b8dc8fc5551d3b09a040a0dc3f4036e067121"
subprocess.run(["git","diff","--exit-code",m["contract_source_commit"],"HEAD","--","contracts","wrappers","Acton.toml","scripts/deploy-v3-mainnet.tolk","scripts/s08-f04-stateinit-offline.tolk","scripts/s08-f04-code-hashes.tolk"],check=True,stdout=subprocess.DEVNULL)
def raw(s):
    assert re.fullmatch(r"[EU]Q[A-Za-z0-9_-]{46}",s)
    d=base64.urlsafe_b64decode(s)
    assert len(d)==36 and d[0] in (0x11,0x51) and d[1]==0
    assert binascii.crc_hqx(d[:34],0)==int.from_bytes(d[34:],"big")
    return "0:"+d[2:34].hex()
inputs=m["public_inputs"]
assert set(inputs)=={"V3_MAINNET_DEPLOYER_ADDRESS","PLATFORM_TREASURY_ADDRESS","V3_MAINNET_DEPLOYMENT_NONCE",*(f"V3_VALIDATOR_{i}_PUBLIC_KEY" for i in range(3))}
assert inputs["V3_MAINNET_DEPLOYMENT_NONCE"]=="2026120701"
assert raw(inputs["V3_MAINNET_DEPLOYER_ADDRESS"])==m["owner_raw"]
assert raw(inputs["PLATFORM_TREASURY_ADDRESS"])==m["treasury_raw"]
keys=[int(inputs[f"V3_VALIDATOR_{i}_PUBLIC_KEY"]) for i in range(3)]
assert len(set(keys))==3 and all(3<n<2**256 for n in keys)
roles=("MARKETPLACE","ESCROW","VERIFIER","COORDINATOR")
assert set(m["addresses_mainnet"])==set(roles)
assert len(set(m["addresses_raw"].values()))==4
for role in roles:
    address=m["addresses_mainnet"][role]
    assert address.startswith("EQ") and raw(address)==m["addresses_raw"][role]
    inputs["V3_EXPECTED_"+role+"_ADDRESS"]=address
with open(sys.argv[1],"w") as f:
    for k,v in inputs.items():
        assert re.fullmatch(r"[A-Z0-9_]+",k) and re.fullmatch(r"[A-Za-z0-9_-]+",v)
        f.write(f"export {k}={v}\n")
PY
source "$tmp/inputs.env"
acton build
acton script scripts/s08-f04-stateinit-offline.tolk | tee "$tmp/state.log"
acton script scripts/s08-f04-code-hashes.tolk | tee "$tmp/code.log"
python3 - "$tmp/state.log" "$tmp/code.log" <<'PY'
import json,pathlib,re,base64,binascii,sys
m=json.loads(pathlib.Path("deploy/v4-mainnet-candidate.json").read_text())
state=pathlib.Path(sys.argv[1]).read_text()
code=pathlib.Path(sys.argv[2]).read_text()
def get(label,text):
    v=re.findall(r"^"+re.escape(label)+r":\s*(\S+)\s*$",text,re.M)
    if len(v)!=1: raise SystemExit("BLOCKED: missing/ambiguous "+label)
    return v[0]
assert get("F04_NETWORK_GLOBAL_ID",state)=="-239"
assert get("F04_THRESHOLD",state)=="3"
assert get("F04_RELEASE_GATE",state)=="NO_GO"
for role,raw in m["addresses_raw"].items():
    canonical=int(get("S09_"+role+"_CANONICAL_STATEINIT_HASH",state))
    assert f"0:{canonical:064x}"==raw, "StateInit mismatch: "+role
    d=base64.urlsafe_b64decode(get("F04_"+role+"_ADDRESS",state))
    assert len(d)==36 and d[0]==0x91 and d[1]==0 and binascii.crc_hqx(d[:34],0)==int.from_bytes(d[34:],"big")
    assert "0:"+d[2:34].hex()==raw
for role,value in m["code_hashes_hex"].items():
    assert f'{int(get("F04_"+role+"_CODE_HASH",code)):064x}'==value, "Code mismatch: "+role
print("V4_PREFLIGHT_OK: four addresses, five code hashes; no transaction sent.")
PY
if [[ "$mode" == "--preflight" ]]; then exit 0; fi
echo "Only deploy the isolated V4 contracts and their bindings. Public trading remains disabled."
echo "Deployment script attaches 1.45 TON in total (additional wallet/network fees may apply)."
echo "Before continuing, inspect all four candidate addresses on a trusted mainnet explorer."
echo "If any deployment transaction was already attempted, STOP and reconcile on-chain state; do not repeat."
echo "Use the designated owner wallet via TonConnect; no seed or private key is required by this launcher."
read -r -p 'Type DEPLOY V4 MAINNET to proceed with interactive signing: ' approval
[[ "$approval" == "DEPLOY V4 MAINNET" ]] || { echo "Cancelled"; exit 1; }
export V3_MAINNET_DEPLOY_APPROVED=true
acton script scripts/deploy-v3-mainnet.tolk --net mainnet --tonconnect || {
  echo "Deployment interrupted. Do not repeat. Inspect all candidate accounts and transaction results."
  exit 1
}
echo "Deployment script finished. Independent mainnet binding verification is still required."
