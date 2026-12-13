// Ordered, single-stage Testnet pilot execution. No persistent approval or timer.
// Never run against shared sponsor until the earlier channel order is reconciled.
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,unlinkSync,fchownSync,fchmodSync,existsSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {privateFile,executeAuctionOnce} from "./nft-auction-executor.mjs";
import {readRefundReceipt} from "./nft-auction-live-receipts.mjs";
import {firstRefundScope} from "./nft-auction-refund-once.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const base="/etc/freegment-nft-auction/pilot-draft",state="/var/lib/freegment-nft-auction";
export const stages=["refund-2","finalize","settle"];
export function closingApproval(p,stage,hashes,t){
 firstRefundScope(p);
 check(stages.includes(stage)&&Array.isArray(hashes)&&hashes.length===(stage==="refund-2"?1:2)&&hashes.every(x=>/^[a-f0-9]{64}$/.test(x))&&Number.isSafeInteger(t),"Invalid closing approval");
 return {...p,executionApproved:true,approvalExpiresAt:t+1800,closingStage:stage,receiptEvidenceHashes:hashes};
}
function fsyncDir(dir){const f=openSync(dir,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function checkSignerDrafts(p){
 const files=[];
 for(let i=0;i<3;i++){
  const dir="/etc/freegment-auction-signer-"+i,d=lstatSync(dir),path=join(dir,"policy.json"),s=lstatSync(path);
  check(d.isDirectory()&&d.uid===0&&(d.mode&0o777)===0o750&&s.isFile()&&s.uid>0&&s.gid===d.gid&&(s.mode&0o777)===0o400,"Signer directory or policy mode mismatch");
  const draft=JSON.parse(privateFile(path,1048576,s.uid));
  check(JSON.stringify(draft)===JSON.stringify(p),"Signer draft differs");
  const seed=lstatSync(join(dir,"seed.hex"));check(seed.isFile()&&seed.uid===s.uid&&seed.gid===s.gid&&(seed.mode&0o777)===0o400,"Signer seed file mode mismatch");
  const approval=join(dir,"approval.json");check(!existsSync(approval),"Previous signer approval exists; reconcile before execution");
  files.push({dir,path:approval,uid:s.uid,gid:s.gid});
 }
 check(new Set(files.map(x=>x.uid)).size===3,"Distinct signer identities required");
 return files;
}
function publishApproval(file,p){
 const fd=openSync(file.path,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify(p));fchownSync(fd,file.uid,file.gid);fchmodSync(fd,0o400);fsyncSync(fd)}finally{closeSync(fd)}
 fsyncDir(file.dir);
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const p=JSON.parse(privateFile(join(base,"policy.json"),1048576));
 firstRefundScope(p);
 const [stage,approval,...extra]=process.argv.slice(2);
 if(stage==="prepare"){
  check(approval===undefined&&extra.length===0,"Prepare is read-only");
  const files=checkSignerDrafts(p);
  console.log(JSON.stringify({networkGlobalId:-3,auctionId:p.auctionId,signersReady:files.length,stages,executionApproved:false,maySign:false,mayBroadcast:false}));
  return;
 }
 check(extra.length===0&&stages.includes(stage)&&approval==="--approve-testnet-"+stage+"-"+p.auctionId,"Exact closing stage approval required");
 const receipts=[readRefundReceipt(p,"1")];if(stage!=="refund-2")receipts.push(readRefundReceipt(p,"2"));
 const approved=closingApproval(p,stage,receipts.map(r=>r.evidenceHash),Math.floor(Date.now()/1000));
 const lockDir=join(state,"attempts"),mutex=join(lockDir,"closing-active");
 const guard=openSync(mutex,"wx",0o600);closeSync(guard);
 const published=[];
 try{
  if(stage==="settle")for(const file of checkSignerDrafts(p)){publishApproval(file,approved);published.push(file)}
  console.log(JSON.stringify(await executeAuctionOnce(approved,lockDir,{checkOnly:false,closingStage:stage})));
 }finally{
  for(const file of published){unlinkSync(file.path);fsyncDir(file.dir)}
  unlinkSync(mutex);fsyncDir(lockDir);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
