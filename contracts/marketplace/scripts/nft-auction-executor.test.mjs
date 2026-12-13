import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {beginCell} from "@ton/core";
import {validateAuctionExecution,executionTask,admitAuctionAttempt,attemptExists,executionProofOptions,local,signerWarmAnchors,validateSignerWarmAnchors} from "./nft-auction-executor.mjs";
const raw=c=>"0:"+c.repeat(64),hex=c=>c.repeat(64),now=1700000000;
const p={networkGlobalId:-3,executionApproved:true,approvalVersion:1,auction:raw("a"),nft:raw("b"),seller:raw("c"),sponsor:raw("d"),auctionId:"123",codeHash:hex("e"),nftCodeHash:hex("f"),approvalExpiresAt:now+3600,feeBps:0,reserveNano:"200000000",costsNano:"0",maxPrincipalNano:"1000000000",validators:[hex("1"),hex("2"),hex("3")]};
const s={...p,chainTime:now,anchor:hex("a"),state:2,paused:false,quarantined:false,leading:"2",endsAt:String(now),bids:[{id:"1",status:1,principalNano:"900000000"},{id:"2",status:0,principalNano:"1000000000"}]};
const b=beginCell().storeUint(0x41554305,32).storeUint(1,64).endCell(),task={key:[-3,p.auction,p.auctionId,"refund","1"].join("/"),kind:"refund",bidId:"1",auction:p.auction,anchor:s.anchor,bodyBoc:b.toBoc().toString("base64"),bodyHash:b.hash().toString("hex"),attachmentNano:"100000000"};
test("pilot approval and exact chain task binding",()=>{
 assert.equal(validateAuctionExecution(p,now),p);
 for(const patch of [{networkGlobalId:-239},{executionApproved:false},{approvalExpiresAt:now},{feeBps:100},{maxPrincipalNano:"1000000001"}])assert.throws(()=>validateAuctionExecution({...p,...patch},now));
 assert.equal(executionTask(p,s,task,now).bodyHash,task.bodyHash);
 assert.throws(()=>executionTask(p,s,{...task,bodyHash:hex("2")},now));
 assert.throws(()=>executionTask(p,{...s,leading:"1"},task,now));
 assert.throws(()=>executionTask(p,{...s,chainTime:now-121},task,now));
});
test("attempt is durable before sending and never auto-retried",()=>{
 const dir=mkdtempSync(join(tmpdir(),"auction-attempt-"));
 try{assert.equal(attemptExists(dir,task.key),false);const path=admitAuctionAttempt(dir,task,p,now);assert.equal(JSON.parse(readFileSync(path,"utf8")).state,"submission-unknown");assert.equal(attemptExists(dir,task.key),true);assert.equal(admitAuctionAttempt(dir,task,p,now),null)}finally{rmSync(dir,{recursive:true,force:true})}
});

test("fixture executor uses chronological history preparation without changing signer defaults",()=>{
 assert.equal(executionProofOptions({...p,fixtureOnly:true}).chronologicalReadOnly,true);
 assert.equal(executionProofOptions(p),local);
 assert.equal(local.chronologicalReadOnly,undefined);
});
test("execution freshness still rejects old or future snapshots and wrong bindings",()=>{
 assert.equal(executionTask(p,{...s,chainTime:now-120},task,now).bodyHash,task.bodyHash);
 assert.throws(()=>executionTask(p,{...s,chainTime:now-121},task,now),/Stale authenticated snapshot/);
 assert.throws(()=>executionTask(p,{...s,chainTime:now+1},task,now),/Stale authenticated snapshot/);
 assert.throws(()=>executionTask(p,{...s,nft:raw("9")},task,now),/Mismatched authenticated snapshot/);
});

test("signer warm anchors are ordered, exact and bounded; no signature authority",()=>{
 const a={masterchainSeqno:10,masterchainRootHash:hex("a"),masterchainFileHash:hex("b")};
 const proof={networkGlobalId:-3,masterchainBlock:"(-1,8000000000000000,12):"+hex("c")+":"+hex("d"),nft:{transfer:a,history:[]}};
 assert.deepEqual(signerWarmAnchors(proof).map(x=>x.seqno),[10,12]);
 assert.throws(()=>signerWarmAnchors({...proof,networkGlobalId:-239}));
 assert.throws(()=>validateSignerWarmAnchors([{seqno:12,rootHash:hex("a"),fileHash:hex("b")},{seqno:10,rootHash:hex("a"),fileHash:hex("b")}]));
 assert.throws(()=>validateSignerWarmAnchors([{seqno:10,rootHash:"bad",fileHash:hex("b")}]));
});
