// Explicitly gated single-auction TESTNET executor candidate. Never install by
// default. No Mainnet transport. A durable attempt is NOT a payment receipt.
import {Cell,beginCell} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync,openSync,closeSync,writeFileSync,fsyncSync,existsSync} from "node:fs";
import {join,isAbsolute,dirname} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {execFileSync,spawn} from "node:child_process";
import {withLiveAuctionProof} from "./nft-auction-live.mjs";
import {prepareAuctionSettlementStatement} from "./nft-auction-integration.mjs";
import {assembleAuctionSettlement} from "./nft-auction-receipts.mjs";
const check=(x,m)=>{if(!x)throw Error(m)};
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const now=()=>Math.floor(Date.now()/1000);
export const local={binary:"/opt/ton-lite-client/lite-client",config:"/opt/ton-lite-client/testnet-global.config.json"};
// Acquire immutable history first and refresh the coherent current account
// proofs before any admission. The existing process-local read-only verifier
// cache is restricted to the pinned synthetic fixture; no send authority.
export function executionProofOptions(p){
 return p.fixtureOnly===true?{...local,chronologicalReadOnly:true}:local;
}
export function privateFile(p,max,uid=process.getuid()){
 check(isAbsolute(p??""),"Absolute private file required");
 const st=lstatSync(p);check(st.isFile()&&st.uid===uid&&(st.mode&0o077)===0&&st.size>0&&st.size<=max,"Invalid private file");
 return readFileSync(p);
}
export function validateAuctionExecution(p,t=now()){
 check(p?.networkGlobalId===-3&&p.executionApproved===true&&p.approvalVersion===1&&raw(p.auction)&&raw(p.nft)&&raw(p.seller)&&raw(p.sponsor)&&p.sponsor!==p.auction&&p.sponsor!==p.nft&&p.sponsor!==p.seller&&hex(p.codeHash)&&hex(p.nftCodeHash),"Explicit isolated Testnet approval required");
 check(typeof p.auctionId==="string"&&/^[1-9][0-9]{0,18}$/.test(p.auctionId)&&BigInt(p.auctionId)<9223372036854775807n,"Invalid auction ID");
 check(Number.isSafeInteger(t)&&Number.isSafeInteger(p.approvalExpiresAt)&&p.approvalExpiresAt>t&&p.approvalExpiresAt<=t+86400,"Expired or excessive approval");
 check(p.feeBps===0&&p.reserveNano==="200000000"&&p.costsNano==="0"&&typeof p.maxPrincipalNano==="string"&&/^[1-9][0-9]{0,9}$/.test(p.maxPrincipalNano)&&BigInt(p.maxPrincipalNano)<=1000000000n,"Zero-fee capped pilot only");
 check(Array.isArray(p.validators)&&p.validators.length===3&&p.validators.every(hex)&&new Set(p.validators).size===3,"Distinct auction keys required");
 if(p.walletMode!==undefined){
  check(p.walletMode==="four-wallet-zero-fee"&&p.fixtureOnly===true&&p.kind==="test_fixture"&&raw(p.manager)&&raw(p.treasury)&&raw(p.buyerA)&&raw(p.buyerB)&&p.manager===p.sponsor&&p.manager===p.treasury&&new Set([p.seller,p.manager,p.buyerA,p.buyerB]).size===4&&![p.seller,p.manager,p.buyerA,p.buyerB].some(a=>a===p.auction||a===p.nft),"Invalid four-wallet Testnet pilot");
 }
 return p;
}
export function bindExecutionSnapshot(p,s,t=now()){
 validateAuctionExecution(p,t);
 check(s.networkGlobalId===-3&&s.auction===p.auction&&s.auctionId===p.auctionId&&s.nft===p.nft&&s.seller===p.seller&&s.codeHash===p.codeHash&&!s.quarantined,"Mismatched authenticated snapshot");
 check(t>=s.chainTime&&t-s.chainTime<=120,"Stale authenticated snapshot");
 check(s.feeBps===0&&s.reserveNano==="200000000"&&s.bids.every(b=>BigInt(b.principalNano)<=BigInt(p.maxPrincipalNano))&&s.bids.length<=20,"Pilot amount or bid count exceeded");
 if(p.walletMode==="four-wallet-zero-fee")check(s.manager===p.manager&&s.treasury===p.treasury&&s.bids.every(b=>b.payer===p.buyerA||b.payer===p.buyerB),"Four-wallet fixture parties mismatch");
 return s;
}
export function executionTask(p,s,task,t=now()){
 bindExecutionSnapshot(p,s,t);
 const bid=s.bids.find(b=>b.id===task.bidId);
 check(bid&&task.auction===p.auction&&task.anchor===s.anchor&&task.key===[-3,p.auction,p.auctionId,task.kind,task.bidId].join("/"),"Task binding mismatch");
 let body,attachmentNano;
 if(task.kind==="refund"){check(bid.status===1&&bid.id!==s.leading,"Refund not due");body=beginCell().storeUint(0x41554305,32).storeUint(BigInt(bid.id),64).endCell();attachmentNano="100000000"}
 else if(task.kind==="finalize"){check(!s.paused&&s.leading===bid.id&&(s.state===3||(s.state===2&&BigInt(s.chainTime)>=BigInt(s.endsAt))),"Auction not ended");body=beginCell().storeUint(0x41554303,32).endCell();attachmentNano="200000000"}
 else {check(task.kind==="settlement-review"&&!s.paused&&s.state===5&&s.leading===bid.id&&s.nftOwner===bid.payer,"Settlement ineligible");return {...task,kind:"settlement-review"}}
 check(task.bodyBoc===body.toBoc().toString("base64")&&task.bodyHash===body.hash().toString("hex")&&task.attachmentNano===attachmentNano,"Task body differs");
 return {...task,bodyBoc:body.toBoc().toString("base64"),bodyHash:body.hash().toString("hex"),attachmentNano};
}
export function settlementDecision(p,s,proof,t=now()){
 bindExecutionSnapshot(p,s,t);
 check(s.state===5&&proof?.nft?.transfer&&hex(proof.nft.transfer.hash),"Authenticated delivery locator required");
 return {anchor:s.anchor,evidenceHash:digest(["freegment-auction-testnet-delivery-v1",p.auction,p.auctionId,p.nft,s.leading,s.nftOwner,s.anchor,proof.nft.transfer.hash,proof.nft.transfer.lt]),costsNano:"0",expiresAt:Math.min(t+900,p.approvalExpiresAt)};
}
function journalPath(dir,key){
 const st=lstatSync(dir);check(isAbsolute(dir)&&st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o077)===0,"Private attempt journal required");return join(dir,digest(key)+".json");
}
export function admitAuctionAttempt(dir,task,p,t=now()){
 validateAuctionExecution(p,t);
 check(task.auction===p.auction&&typeof task.key==="string"&&hex(task.bodyHash)&&typeof task.bodyBoc==="string"&&["100000000","200000000"].includes(task.attachmentNano),"Invalid attempt");
 const path=journalPath(dir,task.key);let fd;
 try{fd=openSync(path,"wx",0o600)}catch(e){if(e.code==="EEXIST")return null;throw e}
 try{writeFileSync(fd,JSON.stringify({version:1,task,policyHash:digest(p),admittedAt:t,state:"submission-unknown",mayRetry:false}));fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(dirname(path),"r");try{fsyncSync(parent)}finally{closeSync(parent)}
 return path;
}
export function attemptExists(dir,key){return existsSync(journalPath(dir,key))}
function serializeProof(proof){
 const x=structuredClone(proof);
 for(const [obj,key] of [[x,"masterchainBlockFile"],[x.auction,"accountBocFile"],[x.auction,"accountProofFile"],[x.nft.account,"accountBocFile"],[x.nft.account,"accountProofFile"],[x.nft.transfer,"blockFile"],...(x.nft.history??[]).map(h=>[h,"blockFile"])]){
  const st=lstatSync(obj[key]);check(st.isFile()&&st.size>0&&st.size<=32*1024*1024,"Invalid proof bytes");obj[key]=readFileSync(obj[key]).toString("base64");
 }
 return x;
}
// Warm only immutable MC anchors. Each signer proves these independently;
// its later full proof still checks all account, transaction and policy bindings.
export function signerWarmAnchors(proof){
 const m=/^\(-1,8000000000000000,(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})$/i.exec(proof.masterchainBlock??"");
 check(m&&proof.networkGlobalId===-3&&proof.nft?.transfer,"Missing Testnet delivery anchors");
 const entries=[...(proof.nft.history??[]),proof.nft.transfer].map(x=>({seqno:x.masterchainSeqno,rootHash:x.masterchainRootHash,fileHash:x.masterchainFileHash}));
 entries.push({seqno:Number(m[1]),rootHash:m[2].toLowerCase(),fileHash:m[3].toLowerCase()});
 return validateSignerWarmAnchors(entries.sort((a,b)=>a.seqno-b.seqno).filter((a,i,all)=>i===0||JSON.stringify(a)!==JSON.stringify(all[i-1])));
}
export function validateSignerWarmAnchors(entries){
 check(Array.isArray(entries)&&entries.length>=1&&entries.length<=5,"Invalid warm anchor count");
 let previous=0;
 for(const a of entries){
  check(Number.isSafeInteger(a.seqno)&&a.seqno>previous&&a.seqno<=4294967295&&hex(a.rootHash)&&hex(a.fileHash),"Invalid ordered warm anchor");
  previous=a.seqno;
 }
 return entries;
}
function startSigner(index,p,anchors){
 const user="freegment-auction-signer-"+index;
 const child=spawn("/usr/sbin/runuser",["-u",user,"--",process.execPath,join(dirname(fileURLToPath(import.meta.url)),"nft-auction-signer.mjs"),String(index)],{stdio:["pipe","pipe","inherit"],env:{PATH:"/opt/ton-node24/bin:/usr/bin:/bin",LANG:"C.UTF-8",CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN:"1"}});
 let readyResolve,readyReject,resultResolve,resultReject;
 const ready=new Promise((a,b)=>{readyResolve=a;readyReject=b}),result=new Promise((a,b)=>{resultResolve=a;resultReject=b});
 // A failed peer may reject before the coordinator awaits its second phase.
 ready.catch(()=>{});result.catch(()=>{});
 let phase=0,out="",failed=false,packet;
 const fail=message=>{
  if(failed)return;failed=true;
  const error=Error("Signer "+index+": "+message);
  readyReject(error);resultReject(error);
  child.stdin.destroy();if(child.exitCode===null&&child.signalCode===null)child.kill("SIGTERM");
 };
 const timer=setTimeout(()=>fail("approval deadline or warm verification timeout"),Math.max(1,Math.min(1500000,(p.approvalExpiresAt-now()-60)*1000)));
 child.on("error",()=>fail("process start failed"));
 child.stdin.on("error",()=>fail("input closed"));
 child.stdout.on("data",b=>{
  if(failed)return;
  out+=b;
  if(out.length>16384){fail("output exceeds bound");return;}
  for(let i;(i=out.indexOf("\n"))>=0;){
   const line=out.slice(0,i);out=out.slice(i+1);
   try{
    const msg=JSON.parse(line);
    if(phase===0&&msg.ready===true&&msg.index===index){phase=1;readyResolve();}
    else if(phase===2&&msg.index===index){phase=3;packet=msg;}
    else throw Error("Unexpected signer phase");
   }catch{fail("invalid protocol output");return;}
  }
 });
 child.on("close",code=>{clearTimeout(timer);if(!failed&&code===0&&phase===3&&!out.trim())resultResolve(packet);else fail("process exited before valid signature");});
 child.stdin.write(JSON.stringify({phase:"warm",policyHash:digest(p),anchors})+"\n");
 return {ready,result,stop:()=>{clearTimeout(timer);if(phase!==3||child.exitCode===null)fail("coordinator stopped");},sign(req){
  check(!failed&&phase===1,"Signer not warm");
  const payload=JSON.stringify({phase:"sign",policyHash:digest(p),...req});
  check(Buffer.byteLength(payload)<=100*1024*1024,"Proof package too large");
  phase=2;child.stdin.end(payload+"\n");
 }};
}
function sendTestnet(p,task,checkOnly){
 const acton="/usr/local/bin/acton"; // verified staging path; no caller-supplied executable
 const root=dirname(dirname(fileURLToPath(import.meta.url))),st=lstatSync(join(root,"wallets.toml"));
 check(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0,"Private isolated sponsor profile required");
 const env={PATH:"/opt/ton-node24/bin:/usr/bin:/bin",HOME:process.env.HOME??"/root",LANG:"C.UTF-8",AUCTION_EXEC_APPROVED:"true",AUCTION_EXEC_NETWORK:"-3",AUCTION_EXEC_CHECK_ONLY:String(checkOnly),AUCTION_EXEC_AUCTION:p.auction,AUCTION_EXEC_SPONSOR:p.sponsor,AUCTION_EXEC_ID:p.auctionId,AUCTION_EXEC_BID:task.bidId,AUCTION_EXEC_KIND:task.kind==="refund"?"1":task.kind==="finalize"?"2":"3",AUCTION_EXEC_BODY:task.bodyBoc,AUCTION_EXEC_BODY_HASH:BigInt("0x"+task.bodyHash).toString(),AUCTION_EXEC_EXPIRES:String(p.approvalExpiresAt)};
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 if(process.env.AUCTION_TESTNET_SPONSOR_MNEMONIC)env.AUCTION_TESTNET_SPONSOR_MNEMONIC=process.env.AUCTION_TESTNET_SPONSOR_MNEMONIC;
 const output=execFileSync(acton,["script","scripts/nft-auction-submit.tolk","--net","testnet"],{cwd:root,env,timeout:180000,maxBuffer:1048576,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
 check(output.includes(checkOnly?"AUCTION_TESTNET_PREFLIGHT: true":"AUCTION_TESTNET_SUBMISSION_OBSERVED: true"),"Expected transport marker absent; reconcile only");
 return output;
}
// A single refund scope can only narrow the ordinary authenticated planner.
export function selectScopedRefund(p,s,tasks,scope){
 check(scope?.bidId==="1"&&scope.recipient===p.buyerA&&scope.amountNano==="700000000"&&p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee","Invalid first refund scope");
 check(s.state===2&&!s.paused&&!s.quarantined&&s.leading==="2"&&s.nftOwner===p.auction&&s.lockedNano==="1500000000"&&s.bids.length===2,"Unexpected scoped refund state; reconcile only");
 const b=s.bids.find(x=>x.id==="1"),high=s.bids.find(x=>x.id==="2");
 check(b?.payer===scope.recipient&&b.status===1&&b.principalNano==="500000000"&&b.reserveNano==="200000000"&&high?.payer===p.buyerB&&high.status===0&&high.principalNano==="600000000"&&high.reserveNano==="200000000","Refund amount or party differs");
 const matches=tasks.filter(t=>t.kind==="refund"&&t.bidId===scope.bidId);
 check(matches.length===1,"No unique scoped refund candidate");
 return matches[0];
}
// Ordered later steps; never select a different task when an admission exists.
export function selectClosingTask(p,s,tasks,stage){
 check(p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee"&&s.leading==="3"&&!s.paused&&!s.quarantined&&s.bids.length===3,"Unexpected buy-now fixture");
 const [a,b,w]=["1","2","3"].map(id=>s.bids.find(x=>x.id===id));
 check(a?.payer===p.buyerA&&a.status===2&&a.principalNano==="500000000"&&b?.payer===p.buyerB&&b.principalNano==="600000000"&&w?.payer===p.buyerA&&w.status===0&&w.principalNano==="1000000000"&&[a,b,w].every(x=>x.reserveNano==="200000000"),"Closing ledger mismatch");
 let kind,id;
 if(stage==="refund-2"){check(s.state===3&&s.nftOwner===p.auction&&b.status===1&&s.lockedNano==="2000000000","Second refund not due");kind="refund";id="2";}
 else if(stage==="finalize"){check(s.state===3&&s.nftOwner===p.auction&&b.status===2&&s.lockedNano==="1200000000","Second refund not dispatched");kind="finalize";id="3";}
 else{check(stage==="settle"&&s.state===5&&s.nftOwner===p.buyerA&&b.status===2&&s.lockedNano==="1200000000","Final delivery not proven");kind="settlement-review";id="3";}
 const found=tasks.filter(t=>t.kind===kind&&t.bidId===id);check(found.length===1,"No unique closing task");return found[0];
}
export async function executeAuctionOnce(p,dir,{checkOnly=true,refundScope,closingStage}={}){
 check(!(refundScope&&closingStage),"Conflicting execution scopes");
 validateAuctionExecution(p);
 const options=executionProofOptions(p);
 const choose=(s,r)=>refundScope?selectScopedRefund(p,s,r.plan.tasks,refundScope):closingStage?selectClosingTask(p,s,r.plan.tasks,closingStage):r.plan.tasks.find(t=>!attemptExists(dir,t.key));
 function dispatch(s,task){
  validateAuctionExecution(p);sendTestnet(p,task,true);
  if(checkOnly)return {state:"preflight",kind:task.kind,mayBroadcast:false};
  if(task.kind==="settlement")bindExecutionSnapshot(p,s);
  const admission=admitAuctionAttempt(dir,task,p);
  if(!admission)return {state:"reconcile",mayBroadcast:false};
  sendTestnet(p,task,false);
  return {state:"submission-observed-awaiting-receipts",kind:task.kind,mayBroadcast:false};
 }
 return withLiveAuctionProof(p,options,async (proof,r)=>{
  const s=bindExecutionSnapshot(p,r.snapshot),candidate=choose(s,r);
  if(candidate&&attemptExists(dir,candidate.key))return {state:"reconcile",mayBroadcast:false};
  if(!candidate)return {state:"no-new-task-or-reconcile",mayBroadcast:false};
  const task=executionTask(p,s,candidate);
  if(task.kind!=="settlement-review")return dispatch(s,task);
  if(checkOnly){
   const issuedAt=now(),decision=settlementDecision(p,s,proof,issuedAt),prepared=prepareAuctionSettlementStatement(s,p,decision,issuedAt);
   return {state:"settlement-preflight",statementHash:prepared.statementHash,mayBroadcast:false};
  }
  check(p.fixtureOnly===true&&closingStage==="settle","Explicit fixture settlement required");
  const sessions=[];
  try{
   const anchors=signerWarmAnchors(proof);
   for(let i=0;i<3;i++)sessions.push(startSigner(i,p,anchors));
   await Promise.all(sessions.map(x=>x.ready));
   console.log(JSON.stringify({signersWarmed:3,maySign:false,mayBroadcast:false}));
   // No statement is issued until all three processes have independently
   // authenticated historical anchors. Keep the same processes and cache.
   return await withLiveAuctionProof(p,options,async (freshProof,fresh)=>{
    const latest=bindExecutionSnapshot(p,fresh.snapshot),c=choose(latest,fresh);
    check(c?.kind==="settlement-review"&&c.key===candidate.key&&!attemptExists(dir,c.key),"Settlement changed during warm-up; reconcile only");
    const currentTask=executionTask(p,latest,c),issuedAt=now(),decision=settlementDecision(p,latest,freshProof,issuedAt),prepared=prepareAuctionSettlementStatement(latest,p,decision,issuedAt);
    check(decision.expiresAt>issuedAt+120,"Approval too short for settlement");
    const req={proof:serializeProof(freshProof),decision,prepared,issuedAt};
    for(const session of sessions)session.sign(req);
    const signatures=await Promise.all(sessions.map(x=>x.result));
    bindExecutionSnapshot(p,latest);
    const a=assembleAuctionSettlement(latest,p,decision,prepared,signatures,issuedAt);
    console.log(JSON.stringify({quorumVerified:true,signatures:3,statementHash:a.statementHash,mayBroadcast:false}));
    check(decision.expiresAt>now()+60,"Statement expires too soon");
    return dispatch(latest,{...currentTask,kind:"settlement",...a,attachmentNano:"200000000"});
   });
  }finally{for(const session of sessions)session.stop();}
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [policy,dir,mode]=process.argv.slice(2);
 check(process.getuid()===0&&["preflight","execute"].includes(mode),"Explicit execution mode required");
 const p=JSON.parse(privateFile(policy,1048576).toString("utf8"));
 console.log(JSON.stringify(await executeAuctionOnce(p,dir,{checkOnly:mode!=="execute"})));
}
