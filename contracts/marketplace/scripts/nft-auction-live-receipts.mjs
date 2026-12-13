// Private Testnet receipt discovery; no signer or send. Indexer rows are only
// locators. Fresh native account proof plus exact dispatch/recipient blocks
// are required before persisting a receipt report.
import {Address,Cell,beginCell,loadMessage} from "@ton/core";
import {createHash} from "node:crypto";
import {mkdtempSync,rmSync,openSync,writeFileSync,fsyncSync,closeSync,lstatSync,existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {privateFile,executionProofOptions} from "./nft-auction-executor.mjs";
import {acquireAuctionTransactionLocator,withLiveAuctionProof} from "./nft-auction-live.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {verifyAuctionReceipts} from "./nft-auction-receipts.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=/^[0-9a-f]{64}$/;
const raw=x=>Address.parse(x).toRawString();
const base="/etc/freegment-nft-auction/pilot-draft",state="/var/lib/freegment-nft-auction";
export function selectReceiptDispatch(rows,p,lock){
 const found=(rows??[]).filter(t=>{try{return raw(t.account)===p.auction&&raw(t.in_msg.source)===p.sponsor&&String(t.in_msg.value)===lock.task.attachmentNano}catch{return false}});
 check(found.length===1,"Dispatch locator absent or ambiguous; reconcile only");return found[0];
}
export function validateReceiptAdmission(p,lock,kind,bidId){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.approvalExpiresAt===0,"Disabled Testnet policy required");
 check((kind==="refund"&&["1","2"].includes(bidId))||(kind==="settlement"&&bidId==="3"),"Unsupported receipt scope");
 const t=lock?.task,key=[-3,p.auction,p.auctionId,kind==="settlement"?"settlement-review":kind,bidId].join("/");
 check(lock.version===1&&lock.state==="submission-unknown"&&lock.mayRetry===false&&Number.isSafeInteger(lock.admittedAt)&&lock.admittedAt>0&&t?.key===key&&t.kind===kind&&t.bidId===bidId&&t.auction===p.auction&&hex.test(t.bodyHash)&&t.attachmentNano===(kind==="refund"?"100000000":"200000000"),"Missing exact admitted task");
 const body=Cell.fromBase64(t.bodyBoc);check(body.hash().toString("hex")===t.bodyHash,"Admission body mismatch");
 if(kind==="refund")check(body.equals(beginCell().storeUint(0x41554305,32).storeUint(BigInt(bidId),64).endCell()),"Wrong refund body");
 return t;
}
export function validateRefundReceipt(p,bidId,r){
 check(["1","2"].includes(bidId),"Invalid refund receipt ID");
 const {evidenceHash,...report}=r;
 const recipient=bidId==="1"?p.buyerA:p.buyerB,amountNano=bidId==="1"?"700000000":"800000000";
 check(hex.test(evidenceHash)&&digest(report)===evidenceHash&&r.networkGlobalId===-3&&r.auction===p.auction&&r.auctionId===p.auctionId&&r.bidId===bidId&&r.kind==="refund"&&r.historicalReceiptsAuthenticated===true&&r.receipts?.length===1&&r.receipts[0].destination===recipient&&r.receipts[0].amountNano===amountNano&&hex.test(r.dispatchHash)&&hex.test(r.receipts[0].transactionHash)&&hex.test(r.receipts[0].messageHash),"Refund receipt missing or inconsistent");
 return r;
}
export function readRefundReceipt(p,bidId){
 check(["1","2"].includes(bidId),"Invalid refund receipt ID");
 return validateRefundReceipt(p,bidId,JSON.parse(privateFile(join(state,"receipt-"+p.auctionId+"-refund-"+bidId+".json"),1048576)));
}
export function readFirstRefundReceipt(p){return readRefundReceipt(p,"1")}
async function run(p,kind,bidId){
 const key=[-3,p.auction,p.auctionId,kind==="settlement"?"settlement-review":kind,bidId].join("/");
 const lock=JSON.parse(privateFile(join(state,"attempts",digest(key)+".json"),1048576)),task=validateReceiptAdmission(p,lock,kind,bidId);
 const dir=mkdtempSync(join(tmpdir(),"auction-receipt-"));
 try{
  const {get}=createFixtureLocatorReader(),{fetcher}=createFixtureRawReader();
  const list=await get("/api/v3/transactions",{account:p.auction,start_utime:Math.max(0,lock.admittedAt-30),end_utime:lock.admittedAt+1800,limit:20});
  const row=selectReceiptDispatch(list.transactions,p,lock);
  const dispatch=await acquireAuctionTransactionLocator(p.auction,row,get,fetcher,dir,"dispatch");
  // Untrusted block bytes only locate outgoing messages. The dispatch and
  // every recipient are independently authenticated below before reporting.
  const d=getExactTransactionCellFromBlock(readFileSync(dispatch.blockFile),{account:p.auction,lt:dispatch.lt,hash:dispatch.hash,shardBlock:dispatch.shardBlock,networkGlobalId:-3}),dm=messages(d.transactionCell);
  check(dm.inbound&&loadMessage(dm.inbound.beginParse()).body.hash().toString("hex")===task.bodyHash&&dm.outbound.length>=1&&dm.outbound.length<=3,"Wrong dispatch body or output count");
  const receiptLocators=[];
  for(const c of dm.outbound){
   const m=loadMessage(c.beginParse());check(m.info.type==="internal"&&!m.info.bounced,"Invalid payout");
   const dest=m.info.dest.toRawString(),b=m.body.beginParse();
   let leg=0;
   if(kind==="refund")check(b.loadUint(32)===0x41554306&&b.loadUintBig(64)===BigInt(bidId),"Wrong refund message");
   else{check(b.loadUint(32)===0x41554308&&b.loadUintBig(64)===BigInt(p.auctionId),"Wrong settlement message");b.skip(256);leg=b.loadUint(8);check([1,2,3].includes(leg),"Wrong payout leg")}
   check(!receiptLocators.some(x=>x.kind===leg),"Duplicate payout leg");
   const list=await get("/api/v3/transactionsByMessage",{msg_hash:c.hash().toString("hex"),direction:"in",limit:10});
   const rows=(list.transactions??[]).filter(t=>{try{return raw(t.account)===dest}catch{return false}});
   check(rows.length===1,"Recipient transaction absent or ambiguous");
   receiptLocators.push({...await acquireAuctionTransactionLocator(dest,rows[0],get,fetcher,dir,"receipt-"+leg),kind:leg});
  }
  const local=executionProofOptions(p);
  const report=await withLiveAuctionProof(p,local,(currentProof)=>verifyAuctionReceipts({policy:p,currentProof,local,kind,bidId,dispatch,receipts:receiptLocators,dispatchBodyHash:task.bodyHash}),{receiptHistory:[dispatch,...receiptLocators]});
  const st=lstatSync(state);check(st.isDirectory()&&st.uid===0&&(st.mode&0o077)===0,"Private receipt directory required");
  const path=join(state,"receipt-"+p.auctionId+"-"+kind+"-"+bidId+".json");
  if(!existsSync(path)){
   const f=openSync(path,"wx",0o600);try{writeFileSync(f,JSON.stringify(report));fsyncSync(f)}finally{closeSync(f)}
   const d=openSync(state,"r");try{fsyncSync(d)}finally{closeSync(d)}
  }else{
   const prev=JSON.parse(privateFile(path,1048576));const {evidenceHash,...r}=prev;
   check(digest(r)===evidenceHash&&prev.dispatchHash===report.dispatchHash&&JSON.stringify(prev.receipts)===JSON.stringify(report.receipts),"Existing receipt conflict");
  }
  return report;
 }finally{rmSync(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const [kind,bidId,...rest]=process.argv.slice(2);check(rest.length===0&&((kind==="refund"&&["1","2"].includes(bidId))||(kind==="settlement"&&bidId==="3")),"Exact receipt scope required");
 const p=JSON.parse(privateFile(join(base,"policy.json"),1048576));console.log(JSON.stringify(await run(p,kind,bidId),null,2));
}
