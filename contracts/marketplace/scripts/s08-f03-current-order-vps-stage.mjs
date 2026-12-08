// S08 F03 one-shot staging for the EXISTING CURRENT Order 1 deployment.
// Reuse pinned testnet refund tx + c5. Fetch raw public proof material and
// independently verify each role before switching the five VPS configs.
// NO wallet secret is read. NO mainnet, signing, broadcast, or refund call.
import {readFileSync,writeFileSync,existsSync,mkdirSync,rmSync,mkdtempSync,
 chownSync,chmodSync,lstatSync,renameSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname,resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {Cell,loadAccount} from "@ton/core";
import {fetchCurrentTestnetVaultProof,fetchHistoricalTestnetBlock}
 from "./v3-testnet-live-proof-acquire.mjs";
import {assertTestnetVaultCodeMatchesTestedBuild,TESTED_VAULT_CODE_HASH}
 from "./v3-testnet-vault-code-parity.mjs";
import {CURRENT_ORDER,V4_ORDER_PINS,UNIFIED_V4_ORDER_PINS,writeCurrentOrderBundles}
 from "./s08-f03-current-order-build-bundles.mjs";
import {verifySingleVpsConfiguration} from "./verify-v3-testnet-single-vps.mjs";
import {hasOrderLock} from "./v3-testnet-order-identity.mjs";

const CURRENT_SHARD="(0,8000000000000000,107226336):6123CCD1D4085DEF36D9317DCD715D60EAAB476E2E1A3C288FB749A47406D1BB:D82ECC6F2B72ABAC174A0D4123317855B22A4E88A97707E25A1804E217408661";
const C5_BASE64="te6ccgEBAwEAYwACCg7DyG0BAQIAAACrYgAJIg8LjWm+an4NPP9PrTpE5I4YEiXttnz/SWZ6FIEfNiBfXhAAQMAAAAAAAAAAAAAAAABycwUGAAAAAAAAAAEAAAAAAAAAAQAAAAAAAAABQL68IAg=";
const C5_SHA="c6aedaa88e4017bd0ac112806b8ef59d42876405eee56cf3675730fd7e875d80";
const VERIFIER="0:d2dcda2de8e8410c7490cc733a2b9e3bb6ac5cf8b615f787f9830a34c001c319";
const ROLES=["ton-v3-testnet-signer-0","ton-v3-testnet-signer-1",
 "ton-v3-testnet-signer-2","ton-v3-testnet-settlement"];
const sha=b=>createHash("sha256").update(b).digest("hex");

function selectVersion(version){
 if(version==="v3")return {order:CURRENT_ORDER,shard:CURRENT_SHARD,c5:Buffer.from(C5_BASE64,"base64"),c5Sha:C5_SHA,verifier:VERIFIER,prefix:"current-order1-"};
 if(version==="v4")return {...V4_ORDER_PINS,shard:V4_ORDER_PINS.mc.shardBlock,c5:readFileSync(new URL("../evidence/s08-f03-order1/verified-c5.boc",import.meta.url)),prefix:"v4-order1-"};
 if(version==="unified-v4")return {...UNIFIED_V4_ORDER_PINS,shard:UNIFIED_V4_ORDER_PINS.mc.shardBlock,c5:Buffer.from(UNIFIED_V4_ORDER_PINS.c5Base64,"base64"),prefix:"unified-v4-order1-"};
 throw Error("Unsupported TESTNET order version");
}
export function readCurrentVaultEnrollmentIdentity(raw,{version="v3"}={}){
 const pins=selectVersion(version),CURRENT_ORDER=pins.order;
 if(!Buffer.isBuffer(raw))throw Error("Expected current native Account BOC");
 const roots=Cell.fromBoc(raw);
 if(roots.length!==1||roots[0].isExotic)throw Error("One ordinary Vault Account cell required");
 const s=roots[0].beginParse();
 if(!s.loadBit())throw Error("Current Vault is not active");
 const account=loadAccount(s);s.endParse();
 if(account.addr.toRawString()!==CURRENT_ORDER.vault||
    account.storage?.state?.type!=="active"||
    !account.storage.state.state?.code||!account.storage.state.state?.data)
  throw Error("Current Vault address or code/data invalid");
 const codeHash=account.storage.state.state.code.hash().toString("hex");
 const d=account.storage.state.state.data.beginParse();
 const owner=d.loadAddress().toRawString();
 const identity=d.loadRef().beginParse();
 const funding=identity.loadRef().beginParse();
 const fundingSource=funding.loadAddress().toRawString();
 const marketplace=funding.loadAddress().toRawString();
 const globalId=funding.loadInt(32);funding.endParse();
 const parties=identity.loadRef().beginParse();
 const verifier=parties.loadAddress().toRawString();
 const buyer=parties.loadAddress().toRawString();parties.endParse();
 const order=identity.loadRef().beginParse();
 const orderId=order.loadUintBig(64).toString();
 const paymentHash=order.loadUintBig(256);order.endParse();identity.endParse();
 if(marketplace!==CURRENT_ORDER.marketplace||globalId!==-3||
    verifier!==pins.verifier||buyer!==CURRENT_ORDER.buyer||
    (version!=="v3"&&(owner!==pins.owner||fundingSource!==pins.fundingSource))||
    orderId!==CURRENT_ORDER.orderId||paymentHash===0n)
  throw Error("Current Vault deployment identity differs from pinned S08 order");
 const balances=d.loadRef().beginParse();
 const principal=balances.loadCoins(),available=balances.loadCoins();
 const inFlight=balances.loadCoins(),paid=balances.loadCoins();
 balances.loadCoins();balances.endParse();
 const op=d.loadRef().beginParse();
 const operation=op.loadUintBig(64),query=op.loadUintBig(64);
 const active=op.loadUintBig(256),template=op.loadUintBig(256);
 const status=op.loadUint(8);
 if(principal!==200000000n||available!==0n||inFlight!==200000000n||
    paid!==0n||operation!==1n||query!==1n||active!==0n||
    status!==2||template!==BigInt("0x"+CURRENT_ORDER.dispatchTemplateHash))
  throw Error("Current Vault no longer needs this settlement or was modified");
 return Object.freeze({owner,verifier,fundingSource,codeHash,
  networkGlobalId:-3,marketplace,buyer,vault:CURRENT_ORDER.vault});
}
function installRoleEvidence(role,name,bytes,prefix="current-order1-"){
 if(!ROLES.includes(role)||!Buffer.isBuffer(bytes)||!bytes.length||
    bytes.length>8*1024*1024)
  throw Error("Invalid enrolled testnet role evidence");
 const dir="/etc/"+role+"/evidence";
 const gid=Number(execFileSync("id",["-g",role],{encoding:"utf8"}).trim());
 if(!Number.isSafeInteger(gid)||gid<1)throw Error("Missing role group");
 if(!existsSync(dir))mkdirSync(dir,{mode:0o750});
 const st=lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o022)!==0)
  throw Error("Unsafe role evidence directory");
 chownSync(dir,0,gid);chmodSync(dir,0o750);
 const dest=join(dir,prefix+name);
 if(existsSync(dest)){
  const stat=lstatSync(dest);
  if(!stat.isFile()||stat.isSymbolicLink()||sha(readFileSync(dest))!==sha(bytes))
   throw Error("Conflicting previously pinned current-order evidence: "+role+"/"+name);
 }else{
  const temp=dest+".stage-"+process.pid;
  writeFileSync(temp,bytes,{flag:"wx",mode:0o600});
  chownSync(temp,0,gid);chmodSync(temp,0o640);renameSync(temp,dest);
 }
 return dest;
}
// Explicit TESTNET-only opt-in after all current historical + live proof checks.
// Existing systemd roles and wallet enrollment are reused without rotation.
function activateCurrentTestnetSettlement(owner,CURRENT_ORDER){
 const report=verifySingleVpsConfiguration();
 if(report.networkGlobalId!==-3||report.signingEnabled!==true||
    report.broadcastEnabled!==false)
  throw Error("Three enrolled TESTNET signers and disabled broadcast required");
 const base="/etc/ton-v3-testnet-settlement",path=base+"/worker.json";
 const worker=JSON.parse(readFileSync(path,"utf8"));
 if(worker.networkGlobalId!==-3||worker.mode!=="assemble-only"||
    worker.marketplace!==CURRENT_ORDER.marketplace||
    worker.epoch!==CURRENT_ORDER.epoch||
    worker.owner!==owner||worker.authorizedSender!==owner||
    typeof worker.actonBinary!=="string"||!worker.actonBinary.startsWith("/")||
    hasOrderLock("/var/lib/ton-v3-testnet-settlement",CURRENT_ORDER))
  throw Error("Current Vault operator, sender or submission state not eligible");
 const signers=ROLES.slice(0,3);
 const start=role=>execFileSync("systemctl",["start",role],{timeout:30000});
 const stop=role=>execFileSync("systemctl",["stop",role],{timeout:30000});
 const mode=(newMode)=>{
  const tmp=path+".activate-"+process.pid;
  const gid=Number(execFileSync("id",["-g",ROLES[3]],{encoding:"utf8"}).trim());
  writeFileSync(tmp,JSON.stringify({...worker,mode:newMode})+"\n",{flag:"wx",mode:0o600});
  chownSync(tmp,0,gid);chmodSync(tmp,0o640);renameSync(tmp,path);
 };
 try{
  for(const role of signers)start(role);
  mode("testnet-submit");
  start(ROLES[3]);
 }catch(error){
  try{stop(ROLES[3]);}catch{}
  try{mode("assemble-only");}catch{}
  for(const role of signers){try{stop(role);}catch{}}
  throw Error("TESTNET activation blocked; services stopped, no retry: "+error.message);
 }
 return {testnetSigningEnabled:true,testnetBroadcastServiceStarted:true,
  networkGlobalId:-3,currentVault:CURRENT_ORDER.vault,chainSettlementConfirmed:false};
}

export async function prepareCurrentOrderVps({fetcher=fetch,activate=false,version="v3"}={}){
 const pins=selectVersion(version),CURRENT_ORDER=pins.order;
 if(process.platform!=="linux"||process.arch!=="x64"||process.getuid?.()!==0)
  throw Error("Root Debian x64 TESTNET evidence staging required");
 // Check enrolled local keys against the exact V4 deployment public keys.
 // No private key material is logged or transferred.
 if(version!=="v3"){
  const keys=JSON.parse(readFileSync("/etc/ton-v3-testnet-relay/public-keys.json","utf8"));
  if(JSON.stringify(keys)!==JSON.stringify(pins.publicKeys))throw Error("V4 deployed verifier keys do not match local Testnet relay");
  const preflight=verifySingleVpsConfiguration();
  if(preflight.networkGlobalId!==-3||!preflight.publicKeysMatched||(activate&&!preflight.signingEnabled))throw Error("Existing V4-compatible TESTNET signer enrollment required");
 }
 const dir=mkdtempSync(join(tmpdir(),"f03-current-stage-"));
 try{
  const [head,shardBytes]=await Promise.all([
   fetchCurrentTestnetVaultProof({account:CURRENT_ORDER.vault,
    minMasterchainSeqno:CURRENT_ORDER.minMasterchainSeqno,fetcher}),
   fetchHistoricalTestnetBlock({blockId:pins.shard,fetcher})
  ]);
  const identity=readCurrentVaultEnrollmentIdentity(head.accountStateBytes,{version});
  // This checks actual TESTNET Vault bytecode against the CI-tested build.
  const codeParity=await assertTestnetVaultCodeMatchesTestedBuild(CURRENT_ORDER.vault);
  if(identity.codeHash!==TESTED_VAULT_CODE_HASH||
     codeParity.codeHash!==identity.codeHash)
   throw Error("Authenticated current Vault code differs from CI-tested build; no signing or broadcast");
  const c5=pins.c5;
  if(sha(c5)!==pins.c5Sha)throw Error("Current-order authenticated c5 asset mismatch");
  const roles=ROLES.map((role,i)=>{
   const old=JSON.parse(readFileSync("/etc/"+role+"/orders/1.json","utf8"));
   const source=old.localProof;
   if(!source||typeof source.binary!=="string"||typeof source.config!=="string")
    throw Error("Missing existing enrolled Lite Client configuration: "+role);
   const blockFile=installRoleEvidence(role,"refund-shard.boc",shardBytes,pins.prefix);
   const actionListFile=installRoleEvidence(role,"c5.boc",c5,pins.prefix);
   // The current full Account cell is eligible as the historical post-state
   // ONLY IF its hash equals the original dispatch HASH_UPDATE. The native
   // verifiers perform that exact check and then authenticate its inclusion
   // at the fresh MC head independently for each role.
   const accountBocFile=installRoleEvidence(role,"account.boc",head.accountStateBytes,pins.prefix);
   const policy={networkGlobalId:-3,marketplace:CURRENT_ORDER.marketplace,
    vault:CURRENT_ORDER.vault,owner:identity.owner,
    verifier:identity.verifier,fundingSource:identity.fundingSource,
    signerIndex:i===3?0:i};
   return {policy,expectedCodeHash:identity.codeHash,
    binary:source.binary,config:source.config,
    serverIndex:source.serverIndex??0,blockFile,actionListFile,accountBocFile};
  });
  const manifest={networkGlobalId:-3,roles};
  const bundlePath=join(dir,"current-bundles.json");
  const validated=writeCurrentOrderBundles({enrollment:manifest,output:bundlePath,version});
  if(validated.roleBundlesVerified!==4)throw Error("All four role bundles required");
  // Keep transport bytes temporary and use only the existing native verifiers
  // for actual authorization. Resident signers fetch fresh proof individually.
  const bundle=JSON.parse(readFileSync(bundlePath,"utf8"));
  bundle.stagingSnapshot={networkGlobalId:-3,account:CURRENT_ORDER.vault,
   masterchainBlock:head.masterchainBlock,shardBlock:head.shardBlock,
   masterchainBoc:head.masterchainBytes.toString("base64"),
   accountProofBoc:head.accountProofBytes.toString("base64")};
  writeFileSync(bundlePath,JSON.stringify(bundle)+"\n",{mode:0o600});
  const stage=execFileSync(process.execPath,[
   resolve(dirname(new URL(import.meta.url).pathname),"v3-testnet-stage-settlement.mjs"),
   bundlePath,version==="unified-v4"?"--migrate-unified-v4-testnet":version==="v4"?"--migrate-v4-testnet":"--migrate-current-testnet"
  ],{encoding:"utf8",timeout:1200000,maxBuffer:32768,
     stdio:["ignore","pipe","pipe"]});
  const applied=JSON.parse(stage.trim().split("\n").at(-1));
  if(typeof applied.migrated!=="boolean"||applied.broadcastEnabled!==false||
     applied.orderId!==CURRENT_ORDER.orderId)
   throw Error("Unexpected current order migration result");
  const started=activate?activateCurrentTestnetSettlement(identity.owner,CURRENT_ORDER):null;
  return {networkGlobalId:-3,orderId:CURRENT_ORDER.orderId,
   vault:CURRENT_ORDER.vault,migrated:applied.migrated,backup:applied.backup,
   fourRoleBundlesVerified:true,
   signingServicesRestarted:!!started,
   broadcastEnabled:!!started,
   chainSettlementConfirmed:false};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname){
 const args=process.argv.slice(2);
 if(new Set(args).size!==args.length||args.some(a=>!["--activate-testnet","--v4","--unified-v4"].includes(a))||(args.includes("--v4")&&args.includes("--unified-v4")))
  throw Error("Usage: node s08-f03-current-order-vps-stage.mjs [--v4 | --unified-v4] [--activate-testnet]");
 console.log(JSON.stringify(await prepareCurrentOrderVps({version:args.includes("--unified-v4")?"unified-v4":args.includes("--v4")?"v4":"v3",activate:args.includes("--activate-testnet")})));
}
