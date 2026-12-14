import test from "node:test";import assert from "node:assert/strict";
import {auctionNano,auctionTon,auctionTerms,nextAuctionBid,AUCTION_RESERVE_NANO} from "../../../supabase/functions/_shared/nft-auction-terms.ts";
test("exact bid math and optional buy now",()=>{
 assert.equal(auctionNano("100.000000001"),100000000001n);
 assert.equal(auctionTon(auctionNano("100")+AUCTION_RESERVE_NANO),"100.2");
 assert.deepEqual(auctionTerms("100","500"),{opening_nano:"100000000000",buy_now_nano:"500000000000"});
 assert.equal(auctionTerms("1","").buy_now_nano,null);
 assert.throws(()=>auctionTerms("100","100"));assert.throws(()=>auctionNano("0.0000000001"));assert.throws(()=>auctionNano("1e3"));
 assert.equal(nextAuctionBid("100","101","1",500),107n);
 assert.equal(nextAuctionBid("100",null,"1",500),100n);
});

test("percentage bid increments use the current highest price, rounded up, with an absolute floor",()=>{
 for(const bps of [100,200,300,400,500])assert.equal(nextAuctionBid("1000000000","100000000000","10000000",bps),100000000000n+10000000n*BigInt(bps));
 assert.equal(nextAuctionBid("1","1001","1",100),1012n);
 assert.equal(nextAuctionBid("1","1001","100",100),1101n);
});
