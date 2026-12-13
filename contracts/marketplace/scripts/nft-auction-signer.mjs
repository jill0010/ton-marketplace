// Separate OS identity and private approval for each TESTNET signer.
import {Cell} from "@ton/core";
import {createHash,createPrivateKey,createPublicKey} from "node:crypto";
import {userInfo,tmpdir} from "node:os";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {observeAuction} from "./nft-auction-observer.mjs";
import {prepareAuctionSettlementStatement} from "./nft-auction-integration.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
import {privateFile,validateAuctionExecution,bindExecutionSnapshot,settlementDecision,selectClosingTask,local,validateSignerWarmAnchors} from "./nft-auction-executor.mjs";
const check=(x,m)=>{if(!x)throw Error(m)};
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const index=Number(process.argv[2]),name="freegment-auction-signer-"+index;
check([0,1,2].includes(index)&&userInfo().username===name,"Wrong signer identity");
const draft=JSON.parse(privateFile("/etc/"+name+"/policy.json",1048576).toString("utf8"));
if(process.argv[3]==="--check-disabled"){
 check(draft.networkGlobalId===-3&&draft.fixtureOnly===true&&draft.executionApproved===false&&draft.approvalExpiresAt===0,"Signer policy must remain disabled");
 const seed=privateFile("/etc/"+name+"/seed.hex",128).toString("utf8").trim();
 check(/^[0-9a-f]{64}$/.test(seed),"Invalid seed encoding");
 const key=createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),Buffer.from(seed,"hex")]),format:"der",type:"pkcs8"});
 const publicKey=createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
 check(publicKey===draft.validators[index],"Signer key mismatch");
 console.log(JSON.stringify({index,publicKey,ready:true,executionApproved:false,maySign:false,mayBroadcast:false}));
 process.exit(0);
}
check(process.argv.length===3,"Unexpected signer argument");
check(draft.executionApproved===false&&draft.approvalExpiresAt===0,"Permanent signer approval forbidden");
const approved=JSON.parse(privateFile("/etc/"+name+"/approval.json",1048576).toString("utf8"));
const {executionApproved,approvalExpiresAt,closingStage,receiptEvidenceHashes,...rest}=approved;
const {executionApproved:_off,approvalExpiresAt:_zero,...expected}=draft;
check(digest(rest)===digest(expected)&&closingStage==="settle"&&Array.isArray(receiptEvidenceHashes)&&receiptEvidenceHashes.length===2&&receiptEvidenceHashes.every(x=>/^[a-f0-9]{64}$/.test(x)),"Temporary settlement approval differs from pinned draft");
const p=validateAuctionExecution(approved);
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
const input=lines[Symbol.asyncIterator]();
async function frame(max){
 const x=await input.next();
 check(!x.done&&Buffer.byteLength(x.value)<=max,"Invalid signer frame");
 return JSON.parse(x.value);
}
const warm=await frame(16384);
check(warm.phase==="warm"&&warm.policyHash===digest(p),"Wrong warm policy");
for(const anchor of validateSignerWarmAnchors(warm.anchors)){
 validateAuctionExecution(p);
 const verified=verifyTestnetMasterchainAnchor({...local,...anchor});
 check(verified.networkGlobalId===-3&&verified.masterchainProofVerified===true,"Warm proof not authenticated");
}
validateAuctionExecution(p);
process.stdout.write(JSON.stringify({index,ready:true})+"\n");
const req=await frame(100*1024*1024);
lines.close();
check(req.phase==="sign","Wrong signer phase");
check(req.policyHash===digest(p)&&Number.isSafeInteger(req.issuedAt)&&req.issuedAt<=Math.floor(Date.now()/1000),"Wrong policy or time");
const dir=mkdtempSync(join(tmpdir(),"auction-signer-"));
try{
 const proof=req.proof;
 for(const [obj,key,label] of [[proof,"masterchainBlockFile","mc"],[proof.auction,"accountBocFile","a-account"],[proof.auction,"accountProofFile","a-proof"],[proof.nft.account,"accountBocFile","n-account"],[proof.nft.account,"accountProofFile","n-proof"],[proof.nft.transfer,"blockFile","n-block"],...(proof.nft.history??[]).map((h,i)=>[h,"blockFile","n-history-"+i])]){
  const bytes=Buffer.from(obj[key],"base64");check(bytes.length>0&&bytes.length<=32*1024*1024&&bytes.toString("base64")===obj[key],"Invalid proof bytes");const path=join(dir,label+".boc");writeFileSync(path,bytes,{mode:0o600,flag:"wx"});obj[key]=path;
 }
 // Recompute native proof locally; never trust coordinator's snapshot.
 const {snapshot:s,plan}=observeAuction(p,proof,local);bindExecutionSnapshot(p,s);
 selectClosingTask(p,s,plan.tasks,"settle");
 const decision=settlementDecision(p,s,proof,req.issuedAt);
 check(digest(decision)===digest(req.decision)&&decision.expiresAt>Math.floor(Date.now()/1000)+60,"Decision mismatch or expiry");
 const prepared=prepareAuctionSettlementStatement(s,p,decision,req.issuedAt);
 check(prepared.statementHash===req.prepared.statementHash&&prepared.statementBoc===req.prepared.statementBoc,"Statement mismatch");
 const seed=privateFile("/etc/"+name+"/seed.hex",128).toString("utf8").trim();
 const packet=signApprovedStatement(Cell.fromBase64(prepared.statementBoc),prepared.statementHash,index,seed);
 check(packet.publicKey===p.validators[index],"Signer key mismatch");
 process.stdout.write(JSON.stringify(packet)+"\n");
}finally{rmSync(dir,{recursive:true,force:true})}
