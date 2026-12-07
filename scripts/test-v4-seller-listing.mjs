import assert from "node:assert/strict";
import test from "node:test";
import { Address, Cell, toNano } from "@ton/core";
import { availableSellerActions, prepareV4SellerAction } from "../src/lib/marketplaceV4Seller.ts";
const a = n => "0:" + n.toString(16).padStart(64, "0");
const row = {product_id:"1", query_id:"2", nft_item:a(3), seller:a(4), price_nano:toNano("265").toString(), product_status:1, escrow_id:"5", escrow_status:0, has_order:false};
const input = {marketplace:a(1), escrow:a(2), wallet:a(4), chain:"-239", listing:row, action:"price", newPrice:"100"};
test("V4 seller action wire encoding and expected old price", () => {
  const tx = prepareV4SellerAction(input);
  assert.equal(Address.parse(tx.address).toRawString(), a(1));
  const s = Cell.fromBase64(tx.payload).beginParse();
  assert.equal(s.loadUint(32), 0x71b00201);
  assert.equal(s.loadUintBig(64), 1n);
  assert.equal(s.loadCoins(), toNano("265"));
  assert.equal(s.loadCoins(), toNano("100"));
  s.endParse();
  assert.equal(tx.amount, toNano("0.05").toString());
});
test("cancel, delist and recover target correct contract and opcode", () => {
  const cancel = prepareV4SellerAction({...input, action:"cancel"});
  assert.equal(Cell.fromBase64(cancel.payload).beginParse().loadUint(32), 0x71b00202);
  const delist = prepareV4SellerAction({...input, action:"withdraw", listing:{...row, product_status:2, escrow_status:1}});
  assert.equal(Cell.fromBase64(delist.payload).beginParse().loadUint(32), 0x71b00012);
  const recovery = prepareV4SellerAction({...input, action:"recover", listing:{...row, product_status:5, escrow_status:7}, recoveryQuery:1n<<63n});
  assert.equal(Address.parse(recovery.address).toRawString(), a(2));
  const s = Cell.fromBase64(recovery.payload).beginParse();
  assert.equal(s.loadUint(32), 0x71b00205); assert.equal(s.loadUintBig(64),5n); assert.equal(s.loadUintBig(64),1n<<63n); s.endParse();
});
test("fail closed for old V3, wrong seller/network, sold or mismatched states", () => {
  for(const patch of [{marketplace:"EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"},{wallet:a(9)},{chain:"-3"},{listing:{...row, product_status:3}},{listing:{...row, has_order:true}},{listing:{...row, escrow_status:1}},{newPrice:"0"},{newPrice:"265"}]) assert.throws(()=>prepareV4SellerAction({...input,...patch}));
  assert.deepEqual(availableSellerActions({...row,product_status:5,escrow_status:8}),[]);
});

import {listingRoute} from "../src/lib/marketplaceListingRoute.ts";
test("V4 new listing route never mixes deployments and keeps legacy pending route",()=>{
 const v3m="EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg",v3e="EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC";
 assert.equal(listingRoute(v3m,v3e,undefined,undefined),"v3");
 assert.equal(listingRoute(v3m,v3e,a(1),a(2)),"v3");
 assert.equal(listingRoute(a(1),a(2),a(1),a(2)),"v4");
 assert.throws(()=>listingRoute(a(1),v3e,a(1),a(2)));
 assert.throws(()=>listingRoute(a(1),a(2),undefined,undefined));
});

import {buildV4WalletPurchase} from "../src/lib/marketplaceV4Purchase.ts";
test("V4 wallet purchase uses exact registered query, fee quote and principal plus reserve",()=>{
 const productUuid="11111111-1111-4111-8111-111111111111",intent="22222222-2222-4222-8222-222222222222";
 const quote={product_id:"3",grossNano:"1000000000",reserveNano:"200000000",totalNano:"1200000000",feeBps:0,platformFeeNano:"0",sellerProceedsNano:"1000000000"};
 const response={...quote,success:true,chain_version:"v4",network:"mainnet",wallet_request_claimed:true,maySign:false,mayBroadcast:false,marketplace_address:a(1),buyer_wallet_raw:a(4),product_uuid:productUuid,intent_id:intent,query_id:"999",deadline_seconds:1300};
 const input={response,quote,productUuid,marketplace:a(1),escrow:a(2),wallet:a(4),chain:"-239",now:1000};
 const tx=buildV4WalletPurchase(input);
 assert.equal(tx.messages[0].amount,"1200000000");assert.equal(tx.from,a(4));assert.equal(tx.validUntil,1300);
 const s=Cell.fromBase64(tx.messages[0].payload).beginParse();
 assert.equal(s.loadUint(32),0x71b00100);assert.equal(s.loadUintBig(64),3n);assert.equal(s.loadCoins(),1000000000n);assert.equal(s.loadUintBig(64),999n);assert.equal(s.loadUint(32),1300);s.endParse();
 for(const patch of [{wallet_request_claimed:false},{mayBroadcast:true},{grossNano:"2000000000"},{feeBps:300},{buyer_wallet_raw:a(5)},{deadline_seconds:1001},{product_id:"4"}])assert.throws(()=>buildV4WalletPurchase({...input,response:{...response,...patch}}));
 assert.throws(()=>buildV4WalletPurchase({...input,chain:"-3"}));assert.throws(()=>buildV4WalletPurchase({...input,marketplace:"EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"}));
});

import {anchoredTonPrice,usdtMicros,buildPublishProductV4Payload} from "../src/lib/marketplaceV4SaleTerms.ts";
test("V4 USDT anchor uses integer ceiling and encodes atomic listing terms",()=>{
 assert.equal(usdtMicros("1000.123456"),1000123456n);
 assert.equal(anchoredTonPrice("1000000000","4000000"),"250");
 assert.equal(toNano(anchoredTonPrice("1","3000000")),334n);
 for(const x of ["0","-1","1.1234567","1e3"])assert.throws(()=>usdtMicros(x));
 assert.throws(()=>anchoredTonPrice("1000000000","0"));
 const payload=buildPublishProductV4Payload({expectedProductId:1n,queryId:2n,nftItem:a(3),collection:a(4),itemIndex:7n,kind:1,priceTon:"250"},{expiresAt:2000000000,anchorMicros:"1000000000"});
 const s=Cell.fromBase64(payload).beginParse();
 assert.equal(s.loadUint(32),0x71b00207);assert.equal(s.loadUintBig(64),1n);assert.equal(s.loadUintBig(64),2n);assert.equal(s.loadAddress().toRawString(),a(3));assert.equal(s.loadAddress().toRawString(),a(4));
 const e=s.loadRef().beginParse();s.endParse();
 assert.equal(e.loadUintBig(256),7n);assert.equal(e.loadUint(8),1);assert.equal(e.loadCoins(),toNano("250"));assert.equal(e.loadUint(32),2000000000);assert.equal(e.loadUintBig(64),1000000000n);e.endParse();
});

test("V4 seller can change anchor and expiry atomically; old fixed-price action disabled for anchor",()=>{
 const listing={...row,anchor_micros:"1000000000",expires_at:2000000000,effective_price_nano:toNano("250").toString()};
 assert(!availableSellerActions(listing).includes("price"));assert(availableSellerActions(listing).includes("terms"));
 const tx=prepareV4SellerAction({...input,listing,action:"terms",newTerms:{expiresAt:0,anchorMicros:"0",priceTon:"100"}});
 const s=Cell.fromBase64(tx.payload).beginParse();assert.equal(s.loadUint(32),0x71b0020a);assert.equal(s.loadUintBig(64),1n);assert.equal(s.loadUint(32),2000000000);assert.equal(s.loadUintBig(64),1000000000n);assert.equal(s.loadUint(32),0);assert.equal(s.loadUintBig(64),0n);assert.equal(s.loadCoins(),toNano("265"));assert.equal(s.loadCoins(),toNano("100"));s.endParse();
 assert.throws(()=>prepareV4SellerAction({...input,listing,action:"price"}));
});

import {selectTonUsdtRate} from "../supabase/functions/_shared/v4-ton-usdt-rate.ts";
test("V4 oracle requires two fresh consistent spot observations",()=>{
 const now=2000000000000,a={price:"4.000000",timestampMs:now-5000},b={price:"4.020000",timestampMs:now-1000};
 assert.deepEqual(selectTonUsdtRate(a,b,now),{rateMicros:"4010000",observedAt:1999999995,expiresAt:2000000175});
 for(const patch of [{price:"4.1"},{timestampMs:now-61000},{timestampMs:now+3000},{price:"0"}])assert.throws(()=>selectTonUsdtRate(a,{...b,...patch},now));
});
