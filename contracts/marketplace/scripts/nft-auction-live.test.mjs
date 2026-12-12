import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell} from "@ton/core";
import {selectAuctionTransaction} from "./nft-auction-live.mjs";
import {expectedAuctionPayouts,assembleAuctionSettlement} from "./nft-auction-receipts.mjs";
import {prepareAuctionSettlementStatement} from "./nft-auction-integration.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const raw=c=>"0:"+c.repeat(64),hex=c=>c.repeat(64),now=1700000000;
test("indexer is only an exact hash/LT locator",()=>{
 const pin={lastTransactionHash:hex("a"),lastTransactionLt:"123"};
 const row={account:raw("a"),lt:"123",hash:hex("a")};
 assert.equal(selectAuctionTransaction([row],raw("a"),pin),row);
 for(const rows of [[{...row,lt:"124"}],[{...row,hash:hex("b")}],[row,row],[]])assert.throws(()=>selectAuctionTransaction(rows,raw("a"),pin));
});
const bid1={id:"1",payer:raw("1"),principalNano:"1000000000",reserveNano:"200000000",status:2},bid2={id:"2",payer:raw("2"),principalNano:"5000000000",reserveNano:"200000000",status:4};
const p={networkGlobalId:-3,auction:raw("c"),nft:raw("d"),seller:raw("a"),treasury:raw("b"),auctionId:"123",codeHash:hex("e")};
const s={...p,quarantined:false,paused:false,state:9,leading:"2",bouncedMask:0,decisionHash:hex("f"),feeBps:100,sellerAmount:"4950000000",treasuryAmount:"60000000",buyerAmount:"190000000",bids:[bid1,bid2]};
test("exact refund and settlement recipients and amount conservation",()=>{
 assert.deepEqual(expectedAuctionPayouts(s,"refund","1"),[{kind:0,destination:raw("1"),amountNano:"1200000000"}]);
 assert.deepEqual(expectedAuctionPayouts(s,"settlement","2").map(x=>x.amountNano),["4950000000","60000000","190000000"]);
 assert.throws(()=>expectedAuctionPayouts({...s,buyerAmount:"1"},"settlement","2"));
 assert.throws(()=>expectedAuctionPayouts({...s,bouncedMask:2},"settlement","2"));
 assert.throws(()=>expectedAuctionPayouts(s,"refund","2"));
});
test("offline quorum body matches contract ABI; invalid packet fails",()=>{
 const seeds=[hex("1"),hex("2"),hex("3")],dummy=beginCell().endCell();
 const validators=seeds.map((seed,i)=>signApprovedStatement(dummy,dummy.hash().toString("hex"),i,seed).publicKey);
 const policy={...p,validators};
 const snap={...s,validators,state:5,anchor:hex("f"),chainTime:now,endsAt:String(now),lockedNano:"5200000000",nftOwner:raw("2"),bids:[bid1,{...bid2,status:0}]};
 const decision={anchor:snap.anchor,evidenceHash:hex("a"),costsNano:"10000000",expiresAt:now+300};
 const prepared=prepareAuctionSettlementStatement(snap,policy,decision,now);
 const statement=beginCell().storeUint(0,1).endCell(); // unrelated signature rejected
 const actual=CellFrom(prepared.statementBoc);
 const packets=seeds.map((seed,i)=>signApprovedStatement(actual,prepared.statementHash,i,seed));
 const out=assembleAuctionSettlement(snap,policy,decision,prepared,packets,now);
 const b=CellFrom(out.bodyBoc).beginParse();assert.equal(b.loadUint(32),0x41554307);assert.equal(b.loadRef().hash().toString("hex"),prepared.statementHash);b.loadRef();b.endParse();assert.equal(out.mayBroadcast,false);
 assert.throws(()=>assembleAuctionSettlement(snap,policy,decision,prepared,packets.slice(0,2),now));
 assert.throws(()=>assembleAuctionSettlement(snap,policy,decision,prepared,[signApprovedStatement(statement,statement.hash().toString("hex"),0,seeds[0]),...packets.slice(1)],now));
});
import {Cell} from "@ton/core";
const CellFrom=s=>Cell.fromBase64(s);

import {prepareAuctionHistory} from "./nft-auction-observer.mjs";
test("read-only history is authenticated oldest first without mutating NFT link order",()=>{
 const p={networkGlobalId:-3,fixtureOnly:true,nft:raw("d")},local={chronologicalReadOnly:true};
 const locators=[9,8,7].map(masterchainSeqno=>({account:p.nft,masterchainSeqno}));
 const seen=[];prepareAuctionHistory(p,locators,local,(l,a)=>{assert.equal(a,p.nft);seen.push(l.masterchainSeqno);return {}});
 assert.deepEqual(seen,[7,8,9]);assert.deepEqual(locators.map(l=>l.masterchainSeqno),[9,8,7]);
 assert.throws(()=>prepareAuctionHistory(p,locators,{},()=>{}));
 assert.throws(()=>prepareAuctionHistory(p,[{account:raw("e"),masterchainSeqno:1}],local,()=>{}));
});

test("receipt and NFT history share chronological authentication before current head refresh",()=>{
 const p={networkGlobalId:-3,fixtureOnly:true,nft:raw("d"),auction:raw("a"),buyerA:raw("b"),buyerB:raw("c"),seller:raw("e"),treasury:raw("f")},local={chronologicalReadOnly:true};
 const nft=[9,8,7].map(masterchainSeqno=>({account:p.nft,masterchainSeqno}));
 const dispatch={account:p.auction,masterchainSeqno:11},receipt={account:p.buyerA,masterchainSeqno:12,kind:0};
 const seen=[];prepareAuctionHistory(p,nft,local,(l,a)=>{assert.equal(a,l.account);seen.push(l.masterchainSeqno);return {}},[dispatch,receipt]);
 assert.deepEqual(seen,[7,8,9,11,12]);
 assert.throws(()=>prepareAuctionHistory(p,nft,local,()=>{},[dispatch,{...receipt,account:raw("0")}]),/Unpinned receipt history/);
 assert.throws(()=>prepareAuctionHistory(p,nft,local,()=>{},[receipt,dispatch]),/Unpinned receipt history/);
});
