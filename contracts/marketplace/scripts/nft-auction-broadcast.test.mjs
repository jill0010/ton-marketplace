import test from "node:test";import assert from "node:assert/strict";
import {auctionNotice,telegramOutcome,runAuctionBroadcast} from "./nft-auction-broadcast.mjs";
const row={kind:"ended",auction_ref:"12345678-1234-1234-1234-123456789abc",title:"@test",amount_nano:"100000000001"};
test("public bilingual notice distinguishes closing from settlement and excludes private data",()=>{
 const n=auctionNotice({...row,payer_wallet:"secret"});assert.match(n.text,/待核验/);assert.match(n.text,/100\.000000001 TON/);assert.ok(!n.text.includes("secret"));assert.equal(n.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/auction/"+row.auction_ref);
 assert.match(auctionNotice({...row,kind:"sold"}).text,/结算已核验/);
 assert.throws(()=>auctionNotice({...row,auction_ref:"https://evil.example"}));
});
test("only explicit Telegram throttling retries, uncertain result never retries",()=>{
 assert.equal(telegramOutcome(429,{ok:false,error_code:429,parameters:{retry_after:70}}).result,"retry");
 assert.equal(telegramOutcome(500,{}).result,"uncertain");assert.equal(telegramOutcome(200,{ok:true,result:{message_id:123}}).result,"sent");
});
test("default runtime disabled",async()=>{assert.deepEqual(await runAuctionBroadcast({},()=>{throw Error("unexpected network")}),{enabled:false,sent:false})});

test("compact auction listing and sale preserve actual amount and auction link",()=>{
 const n=auctionNotice({...row,kind:"listing",deadline:1800003600},{compact:true,custom:true,now:1800000000000});
 assert.match(n.text,/Auction<\/i><\/b>/);assert.match(n.text,/1h 0m/);assert.match(n.text,/<code>100\.000000001<\/code> GRAM/);assert.equal(n.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/auction/"+row.auction_ref);
 assert.match(auctionNotice({...row,kind:"sold"},{compact:true}).text,/Auction Sold/);
});
