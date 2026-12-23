import assert from "node:assert/strict"
import {test} from "node:test"
import {readFileSync} from "node:fs"
import {acceptsAuctionBid,bidValues,displayNano,publicPeerHandle,usernameActions} from "../../src/lib/username-view.ts"
import {AUCTION_MAX_NANO,auctionNano,auctionTon} from "../../supabase/functions/_shared/nft-auction-terms.ts"
import {matchingGift,retryGiftPoster} from "../../src/lib/gift-view.ts"
import {usernameCopy} from "../../src/lib/username-copy.ts"

test("public amount preserves nanounits and never invents a missing rate",()=>{
  assert.equal(displayNano("9007199254.740993001"),9007199254740993001n)
  assert.equal(displayNano("1.01"),1010000000n)
  for(const v of [null,"","1e5","0.0000000001","-1","1,234","1.2 TON"])assert.equal(displayNano(v),null)
})

test("next bid stays exact for display and cannot exceed the shared auction cap",()=>{
  const terms={opening:"1",highest:"1",minimumStep:String(AUCTION_MAX_NANO-1n),stepBps:500}
  const action=()=>usernameActions({state:{kind:"auction",end:20,terms},now:10,verified:true,permissions:{trade:true}})
  assert.equal(bidValues(terms).minimum,AUCTION_MAX_NANO)
  assert.equal(acceptsAuctionBid(terms,auctionNano("1000000000")),true)
  assert.equal(action().primary,"bid")
  assert.throws(()=>auctionNano("1000000000.000000001"))
  assert.equal(acceptsAuctionBid(terms,AUCTION_MAX_NANO+1n),false)
  terms.highest=String(AUCTION_MAX_NANO)
  terms.minimumStep="1"
  const {minimum}=bidValues(terms)
  assert.equal(auctionTon(minimum),"1050000000")
  assert.equal(acceptsAuctionBid(terms,minimum),false)
  assert.equal(action().primary,null)
})

test("public peer labels accept handles only",()=>{
  for(const kind of ["channel","group","bot"]){
    assert.equal(publicPeerHandle(kind,"Test_123"),"@Test_123")
    for(const value of [undefined,"","https://t.me/bad","a b","x".repeat(33)])assert.equal(publicPeerHandle(kind,value),"—")
  }
  assert.equal(publicPeerHandle("gift","Test_123"),null)
})

test("gift media requires the same identity, title, serial and supplied version",()=>{
  const record={id:"1",title:"Whip Cupcake #123452",serial:"123452",version:2}
  assert.equal(matchingGift(record,record.id,record.title,2),record)
  assert.equal(matchingGift(record,"2",record.title,2),undefined)
  assert.equal(matchingGift(record,record.id,record.title,1),undefined)
  assert.equal(matchingGift({...record,serial:""},record.id,record.title,2),undefined)
  assert.notEqual(record.ownershipVerified,true)
  const img={src:"primary",getAttribute(){return this.src}}
  assert.equal(retryGiftPoster(img),false)
  assert.equal(retryGiftPoster(img,"primary"),false)
  assert.equal(retryGiftPoster(img,"fallback"),true)
  assert.equal(retryGiftPoster(img,"fallback"),false)
})

test("account and peer copy covers the eight existing languages",()=>{
  const copy=JSON.parse(readFileSync(new URL("../../src/lib/public-ui-copy.json",import.meta.url),"utf8"))
  for(const lang of ["en","ru","ja","fr","es","zh","zh-TW","ar"]){
    for(const key of ["My Account","My Store","My Orders","My Offers","Open Mini App","My Subscriptions","Account support","Log Out","Connect Telegram","Connect TON","Opening bid"])
      assert.ok(copy[key]?.[lang]?.trim(),lang+" "+key)
    for(const key of ["members","subscribers","noMarketHistory","verified","unknown","pending","stale","peerTerms"])
      assert.ok(usernameCopy(lang)(key)?.trim(),lang+" "+key)
  }
})
