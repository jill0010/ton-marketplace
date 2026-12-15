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

test("auction silent emoji stripping edits one confirmed message without reposting",async()=>{
 const env={V4_AUCTION_OFFICIAL_BROADCAST_ENABLED:"true",V4_OPS_COMPACT_BROADCAST_ENABLED:"true",V4_OPS_BROADCAST_CUSTOM_EMOJI_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_AUCTION_OFFICIAL_BOT_TOKEN:"2:"+"b".repeat(24),V4_AUCTION_OFFICIAL_CHANNEL_ID:"-1000000001"};
 let sends=0,edits=0,finish;
 const r=await runAuctionBroadcast(env,async(u,o)=>{
 const method=u.split("/").at(-1),api=data=>({status:200,json:async()=>({ok:true,result:data})}),rpc=data=>({ok:true,json:async()=>data});
 if(method==="v4_auction_claim_notice")return rpc({...row,kind:"sold",event_key:"fixture",lease:"lease"});
 if(method==="sendMessage"){sends++;return api({message_id:4,chat:{id:-1000000001},entities:[]});}
 if(method==="editMessageText"){edits++;assert.equal(JSON.parse(o.body).message_id,4);return api({message_id:4,chat:{id:-1000000001},text:"Freegment.com\n\nAuction Sold"});}
 if(method==="v4_auction_finish_notice"){finish=JSON.parse(o.body);return rpc(true);}
 return rpc(true);
 });
 assert.equal(r.sent,true);assert.equal(r.emoji_rendering,"fallback_edited");assert.equal(sends,1);assert.equal(edits,1);assert.equal(finish.p_result,"sent");assert.equal(finish.p_message,"4");
});
