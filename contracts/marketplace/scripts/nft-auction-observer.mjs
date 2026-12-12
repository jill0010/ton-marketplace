// Testnet read-only observer. Recompute the current account proof locally.
// No wallet, signer, dispatch, or production release.
import {Address,beginCell,contractAddress,Cell,Dictionary,loadAccount,loadMessage} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,openSync,closeSync,writeFileSync,fsyncSync,lstatSync,existsSync} from "node:fs";
import {join,isAbsolute,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {verifyAuctionNftIdentity,planAuctionActions} from "./nft-auction-integration.mjs";
const check=(x,m)=>{if(!x)throw Error(m)};
const hex=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const raw=a=>a.toRawString();
const isRaw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
const isHash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const read=(p,max)=>{check(typeof p==="string"&&isAbsolute(p),"Absolute file required");const st=lstatSync(p);check(st.isFile()&&st.size>0&&st.size<=max,"Invalid proof file");const b=readFileSync(p);check(b.length>0&&b.length<=max,"Proof size changed");return b};
const one=b=>{const r=Cell.fromBoc(b);check(r.length===1&&!r[0].isExotic,"Ordinary single cell required");return r[0]};
export function decodeAuctionStorage(data){
 const s=data.beginParse(),p=s.loadRef().beginParse(),t=s.loadRef().beginParse();
 const seller=raw(p.loadAddress()),nft=raw(p.loadAddress()),manager=raw(p.loadAddress());p.endParse();
 const auctionId=t.loadUintBig(64).toString(),openingNano=t.loadCoins().toString(),buyNowNano=t.loadCoins().toString(),minStepNano=t.loadCoins().toString(),reserveNano=t.loadCoins().toString(),stepBps=t.loadUint(16),feeBps=t.loadUint(16),duration=t.loadUint(32),extension=t.loadUint(32);t.endParse();
 const dict=s.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 const settlement=s.loadRef().beginParse(),cfg=settlement.loadRef().beginParse(),progress=settlement.loadRef().beginParse();settlement.endParse();
 const treasury=raw(cfg.loadAddress()),networkGlobalId=cfg.loadInt(32),keys=cfg.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));cfg.endParse();
 const validators=[0,1,2].map(i=>keys.get(i)?.toString(16).padStart(64,"0"));check(keys.size===3&&validators.every(isHash)&&new Set(validators).size===3,"Invalid validator config");
 const decisionHash=progress.loadUintBig(256).toString(16).padStart(64,"0"),sellerAmount=progress.loadCoins().toString(),treasuryAmount=progress.loadCoins().toString(),buyerAmount=progress.loadCoins().toString(),bouncedMask=progress.loadUint(8);progress.endParse();
 const state=s.loadUint(8),paused=s.loadBit(),quarantined=s.loadBit(),startedAt=s.loadUintBig(64).toString(),endsAt=s.loadUintBig(64).toString(),leading=s.loadUintBig(64).toString(),lockedNano=s.loadCoins().toString();s.endParse();
 check(dict.size<=10000,"Too many bid records");
 const bids=[...dict].map(([id,cell])=>{const b=cell.beginParse();const r={id:id.toString(),payer:raw(b.loadAddress()),principalNano:b.loadCoins().toString(),reserveNano:b.loadCoins().toString(),status:b.loadUint(8)};b.endParse();return r}).sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
 return {seller,nft,manager,auctionId,openingNano,buyNowNano,minStepNano,reserveNano,stepBps,feeBps,duration,extension,treasury,networkGlobalId,validators,decisionHash,sellerAmount,treasuryAmount,buyerAmount,bouncedMask,state,paused,quarantined,startedAt,endsAt,leading,lockedNano,bids};
}
function account(bytes,address){
 const root=one(bytes),s=root.beginParse();check(s.loadBit(),"Absent account");const a=loadAccount(s);s.endParse();
 check(raw(a.addr)===address&&a.storage.state.type==="active"&&a.storage.state.state.code&&a.storage.state.state.data,"Wrong or inactive account");
 return {root,code:a.storage.state.state.code,data:a.storage.state.state.data,balance:a.storage.balance.coins};
}
function authenticateHead(local,proof,now){
 const block=parseLiteBlockId(proof.masterchainBlock,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(block);check(m,"Invalid MC identity");
 const anchor=verifyTestnetMasterchainAnchor({binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,seqno:Number(m[1]),rootHash:m[2],fileHash:m[3]});
 check(anchor.masterchainProofVerified===true&&anchor.masterchainBlock===block,"MC not authenticated");
 const bytes=read(proof.masterchainBlockFile,32*1024*1024),chainTime=authenticatedBlockGenUtime(bytes,block);
 check(chainTime<=now&&now-chainTime<=120,"Stale MC observation");
 return {block,bytes,chainTime,anchor:m[2].toLowerCase()};
}
function authenticateAccount(head,p,address,codeHash){
 check(isRaw(address)&&isHash(codeHash),"Invalid account pin");
 const bytes=read(p.accountBocFile,8*1024*1024),a=account(bytes,address);
 check(hex(a.code)===codeHash,"Code mismatch");
 const d=verifyRefundShardDescriptor(head.bytes,head.block,p.shardBlock,address);
 check(d.exactDescriptorMatched===true,"Wrong shard descriptor");
 const membership=verifyNativeAccountProof({proof:read(p.accountProofFile,8*1024*1024),accountBoc:bytes,shardBlock:p.shardBlock,account:address,expectedAccountHash:hex(a.root),expectedCodeHash:codeHash,expectedLastTransactionHash:p.lastTransactionHash,expectedLastTransactionLt:p.lastTransactionLt});
 check(membership.blockToStateRootVerified===true&&membership.shardStateToAccountDictionaryPathVerified===true,"Account proof mismatch");
 return {...a,lastHash:membership.lastTransactionHash,lastLt:membership.lastTransactionLt};
}
export function inspectNftTransferBody(body,queryId,recipient){
 const b=body.beginParse();check(b.loadUint(32)===0x5fcc3d14&&b.loadUintBig(64)===BigInt(queryId)&&raw(b.loadAddress())===recipient,"Unexpected NFT transfer");
}
// NFT owner is decoded from the authenticated current synthetic account.
// Older successful transfers are accepted only across a contiguous, bounded
// chain of independently authenticated aborted transactions.
function verifyFixtureOwner(policy,a,expected){
 check(policy.networkGlobalId===-3&&policy.fixtureOnly===true&&policy.kind==="test_fixture"&&policy.mockNftCodeHash===policy.nftCodeHash&&hex(a.code)===policy.mockNftCodeHash,"Only pinned synthetic Testnet fixture");
 const init=beginCell().storeAddress(Address.parseRaw(policy.seller)).endCell();
 check(contractAddress(0,{code:a.code,data:init}).toRawString()===policy.nft,"Fixture StateInit mismatch");
 const d=a.data.beginParse();check(raw(d.loadAddress())===expected,"Fixture owner differs");d.endParse();
 return expected;
}
// Preserve the success gate: report exact decoded fields, never accept a
// failed or unknown action phase on an NFT transfer with outgoing messages.
export function verifyNftTransferExecution(tx,transactionHash){
 const d=tx?.description,c=d?.computePhase,a=d?.actionPhase;
 const details={transactionHash,lt:String(tx?.lt??""),descriptionType:d?.type??null,aborted:d?.aborted??null,destroyed:d?.destroyed??null,computeType:c?.type??null,computeSuccess:c?.success??null,computeExitCode:c?.exitCode??null,actionPresent:!!a,actionSuccess:a?.success??null,actionValid:a?.valid??null,actionNoFunds:a?.noFunds??null,actionResultCode:a?.resultCode??null,actionResultArg:a?.resultArg??null,messagesCreated:a?.messagesCreated??null,skippedActions:a?.skippedActions??null,bounceType:d?.bouncePhase?.type??null};
 const reasons=[];
 if(d?.type!=="generic")reasons.push("description-type");
 if(d?.aborted!==false)reasons.push("aborted-or-unknown");
 if(d?.destroyed!==false)reasons.push("destroyed-or-unknown");
 if(c?.type!=="vm"||c.success!==true)reasons.push("compute-failed-or-unknown");
 if(a?.success!==true||a.resultCode!==0)reasons.push("action-failed-or-unknown");
 if(reasons.length)throw Error("Failed NFT transfer: "+reasons.join(",")+" "+JSON.stringify(details));
 return details;
}
// Only a genuinely aborted compute transaction with no action phase can be
// traversed. Successful unrelated messages and ambiguous executions stop.
export const MAX_NFT_HISTORY=3;
export function failedNftHistoryHop(tx,pin){
 const d=tx?.description;
 check(d?.type==="generic"&&d.aborted===true&&d.destroyed===false&&d.computePhase?.type==="vm"&&d.computePhase.success===false&&!d.actionPhase,"NFT history contains unsupported intervening transaction");
 check(typeof tx.prevTransactionHash==="bigint"&&tx.prevTransactionHash>0n&&typeof tx.prevTransactionLt==="bigint"&&tx.prevTransactionLt>0n&&tx.prevTransactionLt<BigInt(pin.lastTransactionLt),"Invalid NFT predecessor");
 check(Buffer.isBuffer(tx.stateUpdate?.oldHash)&&tx.stateUpdate.oldHash.length===32,"Missing NFT predecessor state");
 return {lastTransactionHash:tx.prevTransactionHash.toString(16).padStart(64,"0"),lastTransactionLt:tx.prevTransactionLt.toString(),postStateHash:tx.stateUpdate.oldHash.toString("hex")};
}
export function bindNftHistoryTransaction(result,pin){
 const tx=result.transaction;
 check(hex(result.transactionCell)===pin.lastTransactionHash&&String(tx.lt)===pin.lastTransactionLt&&Buffer.isBuffer(tx.stateUpdate?.newHash)&&tx.stateUpdate.newHash.toString("hex")===pin.postStateHash,"NFT transaction or state-history link mismatch");
 return tx;
}
// Process-local, exact immutable historical transaction results. Only the
// authenticated verifier populates this cache; never read it from disk or RPC.
const historicalAuctionCache=new WeakMap();
export function prepareAuctionHistory(policy,locators,local,authenticate=authenticateChannelTransaction,receiptHistory=[]){
 check(policy?.networkGlobalId===-3&&policy.fixtureOnly===true&&local.chronologicalReadOnly===true&&Array.isArray(locators)&&locators.length>0&&locators.length<=MAX_NFT_HISTORY+1,"Invalid read-only history");
 check(Array.isArray(receiptHistory)&&receiptHistory.length<=4,"Invalid receipt history bound");
 if(receiptHistory.length){
  check(receiptHistory.length>=2&&receiptHistory[0].account===policy.auction&&receiptHistory.slice(1).every(x=>[policy.buyerA,policy.buyerB,policy.seller,policy.treasury].includes(x.account)&&isRaw(x.account)),"Unpinned receipt history");
 }
 check(locators.every(x=>x.account===policy.nft),"Unpinned NFT history");
 const ordered=[...locators,...receiptHistory].sort((a,b)=>a.masterchainSeqno-b.masterchainSeqno);
 for(const locator of ordered){
  check(Number.isSafeInteger(locator.masterchainSeqno)&&locator.masterchainSeqno>0,"Invalid historical locator");
  // The optional verifier is used only in tests; never cache injected results.
  const result=authenticate(locator,locator.account,local);
  if(authenticate===authenticateChannelTransaction){
   const identity=JSON.stringify(locator),fileHash=createHash("sha256").update(read(locator.blockFile,32*1024*1024)).digest("hex");
   historicalAuctionCache.set(locator,{local,identity,fileHash,result});
  }
 }
}
export function authenticatedAuctionHistory(locator,account,local){
 const cached=local.chronologicalReadOnly===true?historicalAuctionCache.get(locator):undefined;
 if(cached&&cached.local===local&&locator.account===account&&cached.identity===JSON.stringify(locator)&&cached.fileHash===createHash("sha256").update(read(locator.blockFile,32*1024*1024)).digest("hex"))return cached.result;
 return authenticateChannelTransaction(locator,account,local);
}
function authenticateNftOwner(head,policy,s,proof,local){
 const codeHash=policy.nftCodeHash,a=authenticateAccount(head,proof.account,policy.nft,codeHash);
 if(s.state===0&&policy.fixtureOnly===true)return verifyFixtureOwner(policy,a,s.seller);
 const recipient=[5,9,10].includes(s.state)?s.bids.find(b=>b.id===s.leading)?.payer:[7].includes(s.state)?s.seller:s.auction;
 check(isRaw(recipient),"Missing recipient");
 const source=recipient===s.auction?s.seller:s.auction;
 const history=proof.history??[];
 check(Array.isArray(history)&&history.length<=MAX_NFT_HISTORY,"NFT history bound exceeded");
 // The only implemented current-owner decoder is for the pinned synthetic NFT.
 check(history.length===0||policy.fixtureOnly===true,"Historical ownership path is fixture-only");
 let pin={lastTransactionHash:a.lastHash,lastTransactionLt:a.lastLt,postStateHash:hex(a.root)};
 for(const locator of history){
  const skipped=authenticatedAuctionHistory(locator,policy.nft,local);
  pin=failedNftHistoryHop(bindNftHistoryTransaction(skipped,pin),pin);
 }
 const tx=authenticatedAuctionHistory(proof.transfer,policy.nft,local);
 bindNftHistoryTransaction(tx,pin);
 verifyNftTransferExecution(tx.transaction,hex(tx.transactionCell));
 const input=messages(tx.transactionCell).inbound;check(input,"Missing NFT transfer");
 const msg=loadMessage(input.beginParse());check(msg.info.type==="internal"&&!msg.info.bounced&&raw(msg.info.src)===source&&raw(msg.info.dest)===policy.nft,"Wrong NFT transfer parties");
 inspectNftTransferBody(msg.body,recipient===s.auction?s.auctionId:(BigInt(s.auctionId)+1n).toString(),recipient);
 if(policy.fixtureOnly===true)return verifyFixtureOwner(policy,a,recipient);
 verifyAuctionNftIdentity({kind:policy.kind,index:policy.index,collection:policy.collection,address:policy.nft,owner:recipient,initialized:true,itemCode:a.code,observedCodeHash:codeHash},policy,recipient);
 return recipient;
}
export function observeAuction(policy,proof,local,now=Math.floor(Date.now()/1000)){
 check(policy?.networkGlobalId===-3&&proof?.networkGlobalId===-3&&isRaw(policy.auction),"Only pinned Testnet observations");
 const head=authenticateHead(local,proof,now),a=authenticateAccount(head,proof.auction,policy.auction,policy.codeHash),s=decodeAuctionStorage(a.data);
 for(const k of ["auctionId","seller","nft","manager","treasury","feeBps","openingNano","buyNowNano","minStepNano","reserveNano","stepBps","duration","extension","networkGlobalId"])check(s[k]===policy[k],"Immutable auction mismatch: "+k);
 check(JSON.stringify(s.validators)===JSON.stringify(policy.validators)&&a.balance>=BigInt(s.lockedNano),"Validator or balance mismatch");
 const snapshot={...s,auction:policy.auction,codeHash:policy.codeHash,anchor:head.anchor,chainTime:head.chainTime};
 if(s.state===0&&policy.fixtureOnly===true){snapshot.nftOwner=authenticateNftOwner(head,policy,snapshot,proof.nft,local);return {snapshot,plan:{state:"awaiting-custody",tasks:[],mayBroadcast:false},mayBroadcast:false};}
 if(s.quarantined||[0,4,6,8,10].includes(s.state))return {snapshot,plan:{state:s.quarantined?"quarantine":"observe-only",tasks:[],mayBroadcast:false},mayBroadcast:false};
 snapshot.nftOwner=authenticateNftOwner(head,policy,snapshot,proof.nft,local);
 return {snapshot,plan:planAuctionActions(snapshot,policy,{},now),mayBroadcast:false};
}
// Immutable candidate records, NOT dispatch admissions. Repeated observations
// never overwrite the first record or convert it into a send permission.
export function persistAuctionCandidate(dir,task){
 check(isAbsolute(dir)&&typeof task?.key==="string"&&task.mayBroadcast===false&&task.maySign===false,"Read-only candidate required");
 const st=lstatSync(dir);check(st.isDirectory()&&(st.mode&0o077)===0&&st.uid===process.getuid(),"Private journal required");
 const path=join(dir,digest(task.key)+".json"),record={...task,recordType:"candidate-only",maySign:false,mayBroadcast:false};
 let fd;
 try{fd=openSync(path,"wx",0o600)}catch(e){if(e.code!=="EEXIST")throw e;const previous=JSON.parse(read(path,1048576));check(previous.key===task.key&&previous.recordType==="candidate-only"&&previous.bodyHash===task.bodyHash,"Existing candidate conflicts");return false}
 try{writeFileSync(fd,JSON.stringify(record));fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(dirname(path),"r");try{fsyncSync(parent)}finally{closeSync(parent)}return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [policyFile,proofFile,journal]=process.argv.slice(2);const policy=JSON.parse(read(policyFile,1048576)),proof=JSON.parse(read(proofFile,1048576));
 const local={binary:"/opt/ton-lite-client/lite-client",config:"/opt/ton-lite-client/testnet-global.config.json"};
 const r=observeAuction(policy,proof,local);let created=0;for(const task of r.plan.tasks)if(persistAuctionCandidate(journal,task))created++;
 console.log(JSON.stringify({state:r.plan.state,auction:r.snapshot.auction,chainTime:r.snapshot.chainTime,created,tasks:r.plan.tasks.length,maySign:false,mayBroadcast:false}));
}
