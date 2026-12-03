// One-shot TESTNET-only archive -> per-role evidence -> 3/3 task pipeline.
// Requires operator-owned pinned deployment identities; NEVER uses signer keys
// and NEVER authorizes broadcast or repeats the already-paid 0.2 TON refund.
import {readFileSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,renameSync,statSync,lstatSync,chownSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {Address} from "@ton/core";
import {collectOrder1Evidence} from "./s08-f03-order1-fetch-evidence.mjs";

const MARKETPLACE=Address.parse("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM").toRawString();
const VAULT="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const SOURCE=dirname(fileURLToPath(import.meta.url));
const hash=data=>createHash("sha256").update(data).digest("hex");

export function validateOrder1Pins(pins){
 if(!pins||pins.networkGlobalId!==-3||pins.orderId!=="1"||
  pins.marketplace!==MARKETPLACE||pins.vault!==VAULT||
  ![pins.owner,pins.verifier,pins.fundingSource].every(v=>RAW.test(v??""))||
  !HASH.test(pins.expectedCodeHash??"")||
  ![pins.binary,pins.config].every(v=>typeof v==="string"&&v.startsWith("/")&&v.length<1024))
  throw Error("Exact local operator-owned Order 1 TESTNET deployment pins required");
 return pins;
}
function installForRole(role,source,name){
 if(!/^ton-v3-testnet-(?:signer-[012]|settlement)$/.test(role))
  throw Error("Untrusted service identity");
 const gid=Number(execFileSync("id",["-g",role],{encoding:"utf8"}).trim());
 if(!Number.isSafeInteger(gid)||gid<1)throw Error("Missing service group");
 const dir="/etc/"+role+"/evidence";
 mkdirSync(dir,{recursive:true,mode:0o750});
 chownSync(dir,0,gid);
 const bytes=readFileSync(source),dest=join(dir,name);
 if(existsSync(dest)){
  const st=lstatSync(dest);
  if(!st.isFile()||st.isSymbolicLink()||hash(readFileSync(dest))!==hash(bytes))
   throw Error("Existing protected evidence conflicts with authenticated archive: "+dest);
 }else{
  const tmp=dest+".tmp-"+process.pid;
  writeFileSync(tmp,bytes,{flag:"wx",mode:0o640});
  chownSync(tmp,0,gid);renameSync(tmp,dest);
 }
 // Each signer must be able to reopen its *own* authenticated bytes.
 execFileSync("runuser",["-u",role,"--","test","-r",dest]);
 return dest;
}
export async function autoStageOrder1({pinsPath="/etc/ton-v3-testnet-settlement/order1-pins.json",
 collector=collectOrder1Evidence,run=execFileSync}={}){
 if(process.platform!=="linux"||process.getuid?.()!==0)throw Error("Root Linux staging required");
 const st=statSync(pinsPath);
 if(st.uid!==0||(st.mode&0o022)!==0)throw Error("Operator pin file must be root-owned and not group/world writable");
 const pins=validateOrder1Pins(JSON.parse(readFileSync(pinsPath,"utf8")));
 const dir=mkdtempSync(join(tmpdir(),"f03-live-"));
 try{
  const collected=await collector({directory:join(dir,"archive"),binary:pins.binary,config:pins.config});
  if(collected.networkGlobalId!==-3||collected.orderId!=="1"||
     collected.signingApproved!==false||collected.broadcastApproved!==false)
   throw Error("Unexpected authenticated archive result");
  const names=["refund-shard.boc","verified-c5.boc","vault-poststate-account.boc"];
  const roles=[0,1,2,"settlement"].map(i=>{
   const role=typeof i==="number"?"ton-v3-testnet-signer-"+i:"ton-v3-testnet-settlement";
   const signerIndex=typeof i==="number"?i:0;
   const root={};
   for(const name of names){
    const file=collected.files?.[name];
    if(typeof file!=="string"||!existsSync(file))throw Error("Missing verified source: "+name);
    root[name]=installForRole(role,file,"order1-"+name);
   }
   for(const path of [pins.binary,pins.config]){
    run("runuser",["-u",role,"--","test","-r",path]);
   }
   return {policy:{networkGlobalId:-3,marketplace:MARKETPLACE,vault:VAULT,
     signerIndex,owner:pins.owner,verifier:pins.verifier,fundingSource:pins.fundingSource},
     binary:pins.binary,config:pins.config,
     blockFile:root["refund-shard.boc"],
     actionListFile:root["verified-c5.boc"],
     accountBocFile:root["vault-poststate-account.boc"],
     expectedCodeHash:pins.expectedCodeHash};
  });
  const enrollment=join(dir,"enrollment.json"),bundle=join(dir,"bundles.json");
  writeFileSync(enrollment,JSON.stringify({networkGlobalId:-3,roles}),{flag:"wx",mode:0o600});
  run(process.execPath,[join(SOURCE,"s08-f03-order1-build-bundles.mjs"),enrollment,bundle],{
   stdio:"inherit",timeout:240000
  });
  run(process.execPath,[join(SOURCE,"v3-testnet-stage-settlement.mjs"),bundle],{
   stdio:"inherit",timeout:240000
  });
  return {networkGlobalId:-3,orderId:"1",evidenceInstalled:true,taskStaged:true,
   signatureSubmittedByThisScript:false,transactionBroadcastByThisScript:false};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const pinsPath=process.argv[2]??"/etc/ton-v3-testnet-settlement/order1-pins.json";
 console.log(JSON.stringify(await autoStageOrder1({pinsPath})));
}
