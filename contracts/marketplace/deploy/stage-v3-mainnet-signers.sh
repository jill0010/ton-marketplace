#!/usr/bin/env bash
# S09 mainnet validator client staging alongside existing ACTIVE relay/observer.
# Does not touch Testnet signers, copy seeds, start services, sign or broadcast.
set -euo pipefail
umask 077
cd /opt/ton-marketplace
test "$(id -u)" -eq 0 || { echo "Run as root" >&2; exit 1; }
test -x /opt/ton-node24/bin/node
test -f contracts/marketplace/scripts/v3-mainnet-signer-worker.mjs
test -f contracts/marketplace/deploy/systemd/ton-v3-mainnet-signer@.service
if systemctl is-active --quiet ton-v3-mainnet-settlement.service; then
  echo "Refusing to restage active Mainnet settlement service" >&2
  exit 1
fi
for index in 0 1 2; do
  if systemctl is-active --quiet "ton-v3-mainnet-signer@$index.service"; then
    echo "Refusing to restage active Mainnet signer" >&2
    exit 1
  fi
done
for index in 0 1 2; do
  account="ton-v3-mainnet-signer-$index"
  if id "$account" >/dev/null 2>&1; then
    test "$(id -u "$account")" != 0
  else
    useradd --system --no-create-home --shell /usr/sbin/nologin "$account"
  fi
  install -d -o root -g "$account" -m 0750 "/etc/$account"
done
# Before creating accounts, directories, policies or units, reject stale
# Mainnet order identities left by an earlier immutable Marketplace. These
# files carry order-specific authorization and must never be silently reused.
# This check contains no private key reads, token output, signing or broadcast.
 /opt/ton-node24/bin/node --input-type=module <<'NODE_PRECHECK'
import {existsSync,lstatSync,readFileSync} from 'node:fs';
const expected='0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40';
const paths=[
 '/etc/ton-v3-mainnet-settlement/config.json',
 '/etc/ton-v3-mainnet-settlement/order-policy.json',
 ...[0,1,2].flatMap(i=>[
   '/etc/ton-v3-mainnet-signer-'+i+'/worker.json',
   '/etc/ton-v3-mainnet-signer-'+i+'/orders.json'
 ])
];
for(const path of paths){
 if(!existsSync(path))continue;
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o007)!==0||
    stat.size<2||stat.size>1048576)
   throw Error('Unsafe Mainnet identity configuration: '+path);
 const config=JSON.parse(readFileSync(path,'utf8'));
 if(config.networkGlobalId!==-239 ||
    config.marketplace!==expected)
   throw Error('S09 replacement identity conflicts with existing Mainnet policy: '+path);
}
NODE_PRECHECK
# S09 production proof fanout: settlement owns the four immutable proof
# inboxes; all three signers receive read-only access via a supplementary
# group. Signer seeds and signing policies remain private to each signer.
test "$(id -u ton-v3-mainnet-settlement)" != 0
install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0750 /var/lib/ton-v3-mainnet-settlement
install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0750 /var/lib/ton-v3-mainnet-settlement/evidence
for index in 0 1 2; do
  usermod -aG ton-v3-mainnet-settlement "ton-v3-mainnet-signer-$index"
  install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0750 "/var/lib/ton-v3-mainnet-settlement/evidence/signer-$index"
done
install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0750 /var/lib/ton-v3-mainnet-settlement/evidence/submitter
# Prepare the existing Mainnet producer's private input paths, WITHOUT
# enrolling an order, enabling a signer or authorizing a transaction.
# Do not mutate a live settlement worker's environment beneath its process.

install -d -o ton-v3-mainnet-settlement -g ton-v3-mainnet-settlement -m 0700 \
  /var/lib/ton-v3-mainnet-settlement/order-inbox \
  /var/lib/ton-v3-mainnet-settlement/producer-evidence
# Never replace existing policy. No order is approved by this staging step.
if [ ! -e /etc/ton-v3-mainnet-settlement/order-policy.json ]; then
  /opt/ton-node24/bin/node --input-type=module <<'NODE_POLICY'
import {readFileSync,writeFileSync,chownSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const cfg=JSON.parse(readFileSync('/etc/ton-v3-mainnet-settlement/config.json','utf8'));
if(cfg.networkGlobalId!==-239||cfg.mode!=='assemble-only'||
   typeof cfg.marketplace!=='string'||!/^0:[0-9a-f]{64}$/.test(cfg.marketplace)||
   !Number.isSafeInteger(cfg.epoch)||cfg.epoch<1)
 throw Error('Mainnet producer policy must match pinned settlement configuration');
const file='/etc/ton-v3-mainnet-settlement/order-policy.json';
writeFileSync(file,JSON.stringify({networkGlobalId:-239,
 mode:'mainnet-order-task-producer',marketplace:cfg.marketplace,
 epoch:cfg.epoch,orders:{}},null,2)+'\n',{flag:'wx',mode:0o600});
const uid=Number(execFileSync('id',['-u','ton-v3-mainnet-settlement'],{encoding:'utf8'}).trim());
const gid=Number(execFileSync('id',['-g','ton-v3-mainnet-settlement'],{encoding:'utf8'}).trim());
chownSync(file,uid,gid);
NODE_POLICY
fi
# Append missing paths only. Never rotate tokens, overwrite operator choices,
# add orders to an allowlist or change the existing funds release settings.
python3 - <<'PY'
from pathlib import Path
file=Path('/etc/ton-v3-mainnet-settlement/runtime.env')
lines=file.read_text().splitlines()
existing={line.partition('=')[0] for line in lines
          if '=' in line and not line.lstrip().startswith('#')}
defaults={
 'V3_MAINNET_PRODUCER_POLICY_FILE':'/etc/ton-v3-mainnet-settlement/order-policy.json',
 'V3_MAINNET_PRODUCER_INBOX_DIR':'/var/lib/ton-v3-mainnet-settlement/order-inbox',
 'V3_MAINNET_PRODUCER_EVIDENCE_DIR':'/var/lib/ton-v3-mainnet-settlement/producer-evidence',
 'V3_MAINNET_EVIDENCE_DIR':'/var/lib/ton-v3-mainnet-settlement/evidence/submitter',
 'V3_MAINNET_INDEXED_PRODUCER_ENABLED':'false',
}
missing=[key+'='+value for key,value in defaults.items() if key not in existing]
if missing:
    with file.open('a') as output:
        if lines and lines[-1]:output.write('\n')
        output.write('\n'.join(missing)+'\n')
print('S09 producer input staged; indexed producer still disabled.')
PY
# Reuse the verified 3/3 Mainnet public key pins and independent existing relay
# tokens; only signer-i's token is copied to signer-i's own runtime environment.
# No administrator token or private seed ever reaches a signer client.
 /opt/ton-node24/bin/node --input-type=module <<'NODE'
import {readFileSync,existsSync,writeFileSync,chownSync,chmodSync,lstatSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const readPrivate=path=>{
 const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o007)!==0)
  throw Error('Unsafe Mainnet staging source file');
 return readFileSync(path,'utf8');
};
const source=JSON.parse(readPrivate('/etc/ton-v3-mainnet-settlement/config.json'));
const keys=JSON.parse(readPrivate('/etc/ton-v3-mainnet-relay/public-keys.json'));
if(source.networkGlobalId!==-239||source.mode!=='assemble-only'||
   typeof source.marketplace!=='string'||!/^0:[0-9a-f]{64}$/.test(source.marketplace)||
   !Number.isSafeInteger(source.epoch)||source.epoch<1||
   !Array.isArray(keys)||keys.length!==3||new Set(keys).size!==3||
   keys.some(key=>typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))||
   !Array.isArray(source.trustedKeys)||
   JSON.stringify(keys)!==JSON.stringify(source.trustedKeys))
 throw Error('Mainnet settlement and relay public key pins must match before staging');
const relayEnv=readPrivate('/etc/ton-v3-mainnet-relay/runtime.env');
const settlementEnv=readPrivate('/etc/ton-v3-mainnet-settlement/runtime.env');
const get=(data,key)=>{
 const found=data.split(/\r?\n/).filter(line=>line.startsWith(key+'='));
 if(found.length!==1)throw Error('Missing or ambiguous '+key+' runtime setting');
 return found[0].slice(key.length+1);
};
let rpcKey='REPLACE_WITH_MAINNET_READONLY_RPC_KEY';
try{
 const value=get(settlementEnv,'TONCENTER_MAINNET_API_KEY');
 if(value.length>=8&&!value.startsWith('REPLACE_'))rpcKey=value;
}catch{}
for(let i=0;i<3;i++){
 const token=get(relayEnv,'V3_MAINNET_RELAY_SIGNER_'+i+'_TOKEN');
 if(!/^[0-9a-f]{64}$/.test(token))
  throw Error('Mainnet relay signer '+i+' token not safely provisioned');
 const user='ton-v3-mainnet-signer-'+i,dir='/etc/'+user;
 const uid=Number(execFileSync('id',['-u',user],{encoding:'utf8'}).trim());
 const gid=Number(execFileSync('id',['-g',user],{encoding:'utf8'}).trim());
 const files=[
  ['worker.json',JSON.stringify({networkGlobalId:-239,signerIndex:i,
    mode:'mainnet-review-only',marketplace:source.marketplace,
    epoch:source.epoch,trustedKeys:keys},null,2)+'\n',uid,gid],
  ['orders.json',JSON.stringify({networkGlobalId:-239,signerIndex:i,
    mode:'mainnet-order-review-only',marketplace:source.marketplace,
    epoch:source.epoch,orders:{}},null,2)+'\n',uid,gid],
  ['runtime.env','V3_MAINNET_SIGNER_RELAY_TOKEN='+token+'\n'+
    'TONCENTER_MAINNET_API_KEY='+rpcKey+'\n',0,gid]
 ];
 for(const [name,contents,owner,group] of files){
  const path=dir+'/'+name;
  if(existsSync(path)){
   const st=lstatSync(path);
   if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o007)!==0)
    throw Error('Refusing unsafe existing Mainnet signer file');
   // Existing independent review/signing order policy and seed material are
   // never replaced by a deployment refresh. Config drift fails closed.
   if(name==='worker.json'){
    const existing=JSON.parse(readFileSync(path,'utf8'));
    if(existing.networkGlobalId!==-239||existing.signerIndex!==i||
       existing.marketplace!==source.marketplace||
       existing.epoch!==source.epoch||
       JSON.stringify(existing.trustedKeys)!==JSON.stringify(keys))
     throw Error('Mainnet signer '+i+' identity pins differ from active relay');
   }
   if(name==='runtime.env'&&rpcKey!=='REPLACE_WITH_MAINNET_READONLY_RPC_KEY'){
    const previous=readPrivate(path);
    const placeholder='TONCENTER_MAINNET_API_KEY=REPLACE_WITH_MAINNET_READONLY_RPC_KEY';
    const lines=previous.split(/\r?\n/);
    if(lines.filter(line=>line.startsWith('TONCENTER_MAINNET_API_KEY=')).length===1&&lines.includes(placeholder)){
     // Only replace the original staging placeholder, never an operator key.
     writeFileSync(path,lines.map(line=>line===placeholder?'TONCENTER_MAINNET_API_KEY='+rpcKey:line).join('\n'));
     console.log('Provisioned Mainnet read-only RPC for '+user);
    }
   }
   console.log('Preserving existing signer file: '+user+'/'+name);
   continue;
  }
  writeFileSync(path,contents,{flag:'wx',mode:0o600});
  chownSync(path,owner,group);
  chmodSync(path,name==='runtime.env'?0o640:0o600);
 }
 const evidence=dir+'/evidence';
 if(!existsSync(evidence)){
  execFileSync('install',['-d','-o',user,'-g',user,'-m','0700',evidence]);
 }
 const evidenceStat=lstatSync(evidence);
 if(!evidenceStat.isDirectory()||evidenceStat.isSymbolicLink()||
    evidenceStat.uid!==uid||(evidenceStat.mode&0o077)!==0)
  throw Error('Unsafe Mainnet signer evidence directory');
 console.log('Mainnet signer '+i+': private evidence directory staged; signing not enabled');
}
NODE
install -m 0644 contracts/marketplace/deploy/systemd/ton-v3-mainnet-signer@.service /etc/systemd/system/ton-v3-mainnet-signer@.service
# Update the existing disabled assembly unit's directory-mode policy so
# supplementary-group signers can traverse only the settlement proof inbox.
# Never restart, enable or change the active relay/observer.
if systemctl is-active --quiet ton-v3-mainnet-settlement.service; then
  echo "Refusing to restage an active Mainnet settlement unit" >&2
  exit 1
fi
install -m 0644 contracts/marketplace/deploy/systemd/ton-v3-mainnet-settlement.service /etc/systemd/system/ton-v3-mainnet-settlement.service
systemctl daemon-reload
echo "S09: three Mainnet validator review clients staged, disabled and not started."
echo "Existing Mainnet relay, order observer and Testnet signer services were not modified."
echo "Mainnet evidence handoff directories staged; no proofs generated, signatures or broadcasts performed."
echo "Assembly service remains disabled; /etc/ton-v3-mainnet-settlement/ready is deliberately not created."
echo "Mainnet signing remains disabled until chain evidence, per-order policy, keys and production release are ready."
