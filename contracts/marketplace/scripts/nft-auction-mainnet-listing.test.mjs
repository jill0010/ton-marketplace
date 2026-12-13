import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell} from "@ton/core";
import {deriveCustomerAuctionPlan} from "./nft-auction-factory.mjs";
import {decodeOfficialAuctionNft,bindListingAuction,verifyListingNft,MAINNET_AUCTION_CANDIDATE_HASH} from "./nft-auction-mainnet-listing.mjs";
const raw=c=>"0:"+c.repeat(64),addr=c=>Address.parseRaw(raw(c)),hash=c=>c.repeat(64);
const code=beginCell().storeUint(12345,32).endCell();
const row={id:"10000000-0000-0000-0000-000000000001",draft_id:"20000000-0000-0000-0000-000000000001",state:"awaiting_deployment",seller_wallet:raw("1"),nft_address:raw("2"),collection_address:raw("3"),item_index:"1",asset_type:"username",title:"Synthetic test",opening_nano:"100000000000",buy_now_nano:"500000000000",minimum_step_nano:"10000000",fee_bps:100,step_bps:500,duration_seconds:604800,extension_seconds:3600,terms_revision:4};
const policy={networkGlobalId:-239,deploymentApproved:false,executionApproved:false,manager:raw("4"),treasury:raw("5"),validators:[hash("a"),hash("b"),hash("c")],allowedCollections:[{collection_address:row.collection_address,asset_type:"username",code_hash:code.hash().toString("hex")}],codeHash:code.hash().toString("hex")};
function nft(owner,initialized=true){const c=beginCell().storeUint(1,256).storeAddress(addr("3")).endCell();const root=beginCell().storeRef(c).storeBit(initialized);if(initialized)root.storeRef(beginCell().storeAddress(owner).storeRef(beginCell().endCell()).endCell());return root.endCell()}
test("strict NFT storage prefix, exact index and unsupported code rejection",()=>{
 assert.deepEqual(decodeOfficialAuctionNft(nft(addr("1"))),{index:"1",collection:raw("3"),owner:raw("1"),initialized:true});
 assert.throws(()=>decodeOfficialAuctionNft(nft(addr("1"),false)),/Uninitialized/);
 assert.throws(()=>decodeOfficialAuctionNft(beginCell().endCell()));
 assert.throws(()=>verifyListingNft(row,policy,code,nft(addr("1")),raw("1")),/Unapproved NFT item code/);
 assert.throws(()=>verifyListingNft({...row,item_index:"2"},policy,code,nft(addr("1")),raw("1")),/index changed/);
 assert.match(MAINNET_AUCTION_CANDIDATE_HASH,/^[a-f0-9]{64}$/);
});
function phase(data,state,paused=true){
 const s=data.beginParse(),p=s.loadRef(),t=s.loadRef();assert.equal(s.loadBit(),false);const st=s.loadRef();
 return beginCell().storeRef(p).storeRef(t).storeBit(false).storeRef(st).storeUint(state,8).storeBit(paused).storeBit(false).storeUint(0,64).storeUint(0,64).storeUint(0,64).storeCoins(0).endCell();
}
test("deployment and custody must match the exact frozen terms and current owner",()=>{
 const {init,report}=deriveCustomerAuctionPlan(row,policy,code);
 assert.deepEqual(bindListingAuction(report,init.data,1000000000n,row.seller_wallet),{state:"deployed-awaiting-custody",custodyVerified:false});
 const held=phase(init.data,1);
 assert.deepEqual(bindListingAuction(report,held,1000000000n,report.auction),{state:"custody-observed-paused",custodyVerified:true});
 assert.throws(()=>bindListingAuction(report,held,1000000000n,row.seller_wallet),/ownership/);
 assert.throws(()=>bindListingAuction(report,init.data,1000000000n,report.auction),/ownership/);
 assert.throws(()=>bindListingAuction(report,held,249999999n,report.auction),/funding/);
 assert.throws(()=>bindListingAuction(report,phase(init.data,1,false),1000000000n,report.auction),/pristine/);
 assert.throws(()=>bindListingAuction(report,phase(init.data,2),1000000000n,report.auction),/pristine/);
 assert.throws(()=>bindListingAuction({...report,terms:{...report.terms,feeBps:0}},held,1000000000n,report.auction),/terms changed/);
});
