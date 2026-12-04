#!/usr/bin/env bash
set -euo pipefail
# Provision only. Do not start signers or migrate private keys.
[[ $(id -u) == 0 ]] || { echo "Run as root"; exit 1; }
source /etc/os-release
[[ "$ID" == debian && "$VERSION_ID" == 12 && $(uname -m) == x86_64 ]] || { echo "Debian 12 x86_64 required"; exit 1; }

# Maintenance mode must not provision accounts, change permissions on private
# directories or touch service configuration before verifying a stopped worker.
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
# Explicit maintenance-only synchronization of the existing Acton bind mount.
# Never copy private configuration, delete order locks, or start a service.
if [[ "${1:-}" == "--sync-testnet-runtime" ]]; then
  unit=ton-v3-testnet-settlement.service
  runtime=/var/lib/ton-v3-testnet-settlement/acton-project
  source_dir="$repo/contracts/marketplace"
  [[ -d "$runtime" && ! -L "$runtime" ]] || { echo "Existing runtime directory required"; exit 1; }
  [[ "$(realpath "$runtime")" == "$runtime" ]] || exit 1
  [[ "$(systemctl show "$unit" -p ActiveState --value)" == inactive ]] || { echo "Stop settlement service before maintenance"; exit 1; }
  systemctl cat "$unit" | grep -F "$runtime:$source_dir" >/dev/null || { echo "Expected bind mapping not found"; exit 1; }
  [[ "$(systemctl show "$unit" -p MainPID --value)" == 0 ]] || { echo "Settlement process is still running"; exit 1; }
  # Verify the actual checkout is clean, including staged changes. Never sync
  # symlink paths or follow a symlink inside the private runtime directory.
  git -C "$repo" diff --quiet HEAD -- contracts/marketplace || { echo "Dirty contract checkout"; exit 1; }
  git -C "$repo" diff --cached --quiet HEAD -- contracts/marketplace || { echo "Staged contract changes"; exit 1; }
  [[ ! -L "$runtime" ]] || exit 1
  # Generate and validate the full update plan before writing any runtime file.
  # Keep temporary staging outside the private runtime and do not copy secrets.
  stage="$(mktemp -d /tmp/ton-v3-testnet-sync.XXXXXXXX)"
  trap 'rm -rf -- "$stage"' EXIT
  mapfile -d '' tracked < <(git -C "$repo" ls-files -z -- contracts/marketplace)
  for file in "${tracked[@]}"; do
    relative="${file#contracts/marketplace/}"
    [[ "$relative" != "$file" && "$relative" != /* && "$relative" != *..* ]] || exit 1
    [[ -f "$repo/$file" && ! -L "$repo/$file" ]] || { echo "Invalid tracked source file"; exit 1; }
    parent="$runtime"
    subdir="${relative%/*}"
    if [[ "$subdir" != "$relative" ]]; then
      IFS=/ read -r -a parts <<< "$subdir"
      for part in "${parts[@]}"; do
        parent="$parent/$part"
        [[ ! -L "$parent" ]] || { echo "Refusing runtime symlink: $parent"; exit 1; }
        [[ ! -e "$parent" || -d "$parent" ]] || exit 1
      done
    fi
    target="$runtime/$relative"
    [[ ! -L "$target" ]] || { echo "Refusing runtime symlink: $target"; exit 1; }
    [[ ! -e "$target" || -f "$target" ]] || exit 1
    install -D -m "$(stat -c %a "$repo/$file")" "$repo/$file" "$stage/$relative"
    cmp -s "$repo/$file" "$stage/$relative" || exit 1
  done
  # The service is stopped and all paths were validated. Copy the prepared
  # files, leaving untracked runtime state, per-order locks and keys untouched.
  for file in "${tracked[@]}"; do
    relative="${file#contracts/marketplace/}"
    install -D -m "$(stat -c %a "$repo/$file")" -o root -g ton-v3-testnet-settlement "$stage/$relative" "$runtime/$relative"
    cmp -s "$repo/$file" "$runtime/$relative" || exit 1
  done
  echo "Tracked runtime files synchronized and compared. Service remains stopped; no transactions."
  exit 0
fi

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

node="$(command -v node)"
[[ -n "$node" ]] || { echo "Node executable required"; exit 1; }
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
# Required values are provisioned locally, never committed to Git.
# Template is non-secret and installation never overwrites existing files.
for u in ton-v3-testnet-relay ton-v3-testnet-settlement ton-v3-testnet-signer-{0,1,2}; do
  if [[ ! -e "/etc/$u/service.env" ]]; then
    case "$u" in
      *-relay)
        content='# V3_RELAY_ADMIN_TOKEN=...
# V3_RELAY_SIGNER_0_TOKEN=...
# V3_RELAY_SIGNER_1_TOKEN=...
# V3_RELAY_SIGNER_2_TOKEN=...
# V3_RELAY_PUBLIC_KEYS_FILE=/etc/ton-v3-testnet-relay/public-keys.json
# V3_RELAY_DB_FILE=/var/lib/ton-v3-testnet-relay/tasks.json'
        ;;
      *-settlement) content='# V3_RELAY_ADMIN_TOKEN=...';;
      *) content='# V3_SIGNER_RELAY_TOKEN=...';;
    esac
    printf '%s\n' "$content" > "/etc/$u/service.env"
    chown root:"$u" "/etc/$u/service.env"
    chmod 0640 "/etc/$u/service.env"
  fi
done
# Optional sixth service for unsigned task production. The policy and inbox
# are local, private, and require separate operator configuration. Never start
# or enable it automatically during installation or review configuration.
producer_unit=/etc/systemd/system/ton-v3-testnet-settlement-inbox.service
install -d -m 0700 -o ton-v3-testnet-settlement -g ton-v3-testnet-settlement \
  /var/lib/ton-v3-testnet-settlement/inbox
if [[ ! -e "$producer_unit" ]]; then
  cat > "$producer_unit" <<EOF
[Unit]
Description=TON V3 testnet unsigned settlement task inbox (NO signing)
After=network-online.target ton-v3-testnet-relay.service
Wants=network-online.target
ConditionPathExists=/etc/ton-v3-testnet-settlement/producer.json
[Service]
Type=simple
User=ton-v3-testnet-settlement
Group=ton-v3-testnet-settlement
WorkingDirectory=$repo
Environment=NODE_ENV=production
EnvironmentFile=/etc/ton-v3-testnet-settlement/service.env
ExecStart=$node $repo/contracts/marketplace/scripts/v3-testnet-settlement-task-inbox.mjs --poll
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
PrivateDevices=true
CapabilityBoundingSet=
AmbientCapabilities=
ReadOnlyPaths=/etc/ton-v3-testnet-settlement
ReadWritePaths=/var/lib/ton-v3-testnet-settlement
[Install]
WantedBy=multi-user.target
EOF
  chmod 0644 "$producer_unit"
fi
systemctl daemon-reload
echo "Six service definitions installed (including optional unsigned inbox). No service started; signing and broadcasting remain disabled."
echo "Populate each service.env, relay public keys, and worker.json before enabling any service."
echo "Read-only activation preflight: $node $repo/contracts/marketplace/scripts/verify-v3-testnet-single-vps.mjs"

# Explicit local configuration mode; never enable signing or broadcasting.
if [[ "${1:-}" == "--configure-review" ]]; then
  if grep -q '^V3_RELAY_ADMIN_TOKEN=' /etc/ton-v3-testnet-relay/service.env; then
    echo "Existing credentials preserved; refusing token rotation on repeated configure"
    exit 0
  fi
  "$node" --input-type=module <<'NODE'
import {readFileSync,writeFileSync,renameSync,chownSync,chmodSync} from "node:fs";
import {randomBytes,createPrivateKey,createPublicKey} from "node:crypto";
import {execFileSync} from "node:child_process";
const keys=["ca7a36e92d25f94e480c2fcc2ea9a275a2e24d86bae9f0ff008dbcedaec7beb1","bf53171515a6fdd03448391d4a97882dae78b582bfdcfbbe720ffbca6d9a11b3","2f5f127c63a371873b347b324cb600aa5abe7ea5aa6de909956b8f58ac45c427"];
const prefix="ton-v3-testnet-";
for(let i=0;i<3;i++){
 const seed=readFileSync("/etc/"+prefix+"signer-"+i+"/seed.hex","utf8").trim();
 if(!/^[0-9a-f]{64}$/i.test(seed))throw Error("Invalid seed format at index "+i);
 const priv=createPrivateKey({key:Buffer.from("302e020100300506032b657004220420"+seed,"hex"),format:"der",type:"pkcs8"});
 const pub=createPublicKey(priv).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
 if(pub!==keys[i])throw Error("Registered key mismatch at index "+i);
}
const admin=randomBytes(32).toString("hex"),tokens=keys.map(()=>randomBytes(32).toString("hex"));
function put(role,file,data){
 const user=prefix+role,p="/etc/"+user+"/"+file;
 const gid=Number(execFileSync("id",["-g",user],{encoding:"utf8"}).trim());
 const tmp=p+".new";
 writeFileSync(tmp,data,{mode:0o600,flag:"wx"});
 chownSync(tmp,0,gid);chmodSync(tmp,0o640);renameSync(tmp,p);
}
put("relay","public-keys.json",JSON.stringify(keys)+"\n");
put("relay","service.env",["V3_RELAY_ADMIN_TOKEN="+admin,...tokens.map((t,i)=>"V3_RELAY_SIGNER_"+i+"_TOKEN="+t),"V3_RELAY_PUBLIC_KEYS_FILE=/etc/"+prefix+"relay/public-keys.json","V3_RELAY_DB_FILE=/var/lib/"+prefix+"relay/tasks.json"].join("\n")+"\n");
for(let i=0;i<3;i++){
 put("signer-"+i,"service.env","V3_SIGNER_RELAY_TOKEN="+tokens[i]+"\n");
 put("signer-"+i,"worker.json",JSON.stringify({networkGlobalId:-3,signerIndex:i,mode:"single-vps-testnet-review"})+"\n");
}
put("settlement","service.env","V3_RELAY_ADMIN_TOKEN="+admin+"\n");
put("settlement","worker.json",JSON.stringify({
 networkGlobalId:-3,mode:"assemble-only",
 marketplace:"0:e1ce7e8b9b8705900d74cc5a4b2a542428a62bf5e52769777138cd036b06d24e",
 epoch:1,trustedKeys:keys
})+"\n");
console.log("All five review/assembly service configurations created for isolated testnet 3/3 Marketplace. No signing, services or broadcast enabled.");
NODE
fi

# Explicit operator opt-in for three existing, enrolled TESTNET-only signers.
# Preflight must pass before changing modes. Does not start any service,
# create keys, bypass account proofs, or enable transaction broadcasting.
if [[ "${1:-}" == "--enable-testnet-signing" ]]; then
  "$node" "$repo/contracts/marketplace/scripts/verify-v3-testnet-single-vps.mjs"
  "$node" --input-type=module <<'SIGNING_CONFIG'
import {readFileSync,writeFileSync,chownSync,chmodSync,renameSync} from "node:fs";
import {execFileSync} from "node:child_process";
for(let i=0;i<3;i++){
 const role="ton-v3-testnet-signer-"+i;
 const path="/etc/"+role+"/worker.json";
 const cfg=JSON.parse(readFileSync(path,"utf8"));
 if(cfg.networkGlobalId!==-3||cfg.signerIndex!==i||
    !["single-vps-testnet-review","single-vps-testnet-signing"].includes(cfg.mode))
   throw Error("Invalid local TESTNET signer configuration at index "+i);
 const gid=Number(execFileSync("id",["-g",role],{encoding:"utf8"}).trim());
 const temp=path+".signing-new";
 writeFileSync(temp,JSON.stringify({...cfg,mode:"single-vps-testnet-signing"})+String.fromCharCode(10),{flag:"wx",mode:0o600});
 chownSync(temp,0,gid);chmodSync(temp,0o640);renameSync(temp,path);
}
console.log("Three TESTNET signer modes configured. No services started; broadcasting disabled.");
SIGNING_CONFIG
  "$node" "$repo/contracts/marketplace/scripts/verify-v3-testnet-single-vps.mjs"
fi
