import {marketPageCount,marketPageSize,channelBatchLimit,selectChannelBatch,filterSavedChannels,filterMarketListings,prepareChannelBatch,nanoPriceInput,validBatchPrice} from "../src/lib/offchain-asset-selection.ts"
function equal(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
const rows=Array.from({length:13},(_,i)=>({chat_id:String(-i-1),username:"channel"+i,title:"Title "+i,state:i===0?"listed":i===1?"suspended":i===2?"delisted":"draft",price_nano:"1234567890"}))
const listings=[
 {username:"example_channel",title:"测试频道",chat_type:"channel",price_nano:"9007199254740993",checked_at:"2026-12-16T00:00:00Z"},
 {username:"example_group",title:"测试群组",chat_type:"supergroup",price_nano:"9007199254740992",checked_at:"2026-12-16T00:01:00Z"}
]
Deno.test("market search accepts the displayed @handle, mixed case and localized titles",()=>{
 const search=(query:string,kind="all")=>filterMarketListings(listings,query,kind,"recent").map(row=>row.username)
 equal(search("  @Example_Channel  "),["example_channel"])
 equal(search("EXAMPLE_CHANNEL"),search("@example_channel"))
 equal(search("测试","supergroup"),["example_group"])
 equal(search("@example","channel"),["example_channel"])
 equal(search("频道","supergroup"),[])
 equal(search(""),["example_group","example_channel"])
 equal(filterMarketListings([],"@example","all","recent"),[])
})
Deno.test("market filters preserve exact nano prices, legacy channels and the original page",()=>{
 const prices=(sort:string)=>filterMarketListings(listings,"","all",sort).map(row=>row.price_nano)
 equal(prices("price_asc"),["9007199254740992","9007199254740993"])
 equal(prices("price_desc"),["9007199254740993","9007199254740992"])
 equal(listings[0].username,"example_channel")
 const legacy={username:"legacy",title:"",price_nano:"1",checked_at:listings[0].checked_at}
 equal(filterMarketListings([legacy],"@legacy","channel","recent"),[legacy])
 equal(filterMarketListings([legacy],"","supergroup","recent"),[])
})
Deno.test("saved channel selection excludes active and suspended rows, dedupes and caps batches",()=>{
 const ids=selectChannelBatch(rows,["-1","-3","-3","unknown"],rows.map(r=>r.chat_id))
 equal(ids.length,channelBatchLimit);equal(ids.includes("-1"),false);equal(ids.includes("-2"),false);equal(ids[0],"-3")
 equal(prepareChannelBatch(rows,["-1","-3"]),{input:"@channel2",prices:{channel2:"1.23456789"}})
})
Deno.test("filter and exact decimal conversion",()=>{
 equal(filterSavedChannels(rows,"@channel2","delisted").map(r=>r.chat_id),["-3"])
 equal(filterSavedChannels(rows,"title 1","listed"),[])
 equal(nanoPriceInput("1"),"0.000000001");equal(nanoPriceInput("999999999999999999"),"999999999.999999999");equal(nanoPriceInput(null),"")
 equal(["0","0.000","1e3","-1","1.0000000001","1","0.000000001"].map(validBatchPrice),[false,false,false,false,false,true,true])
})

Deno.test("groups participate in the same bounded selection only when enabled",()=>{const group={chat_id:"-2000",username:"groupfixture",title:"Group",state:"draft",price_nano:null,chat_type:"supergroup"};equal(selectChannelBatch([group],[],[group.chat_id]),[]);equal(selectChannelBatch([group],[],[group.chat_id],true),[group.chat_id]);equal(prepareChannelBatch([group],[group.chat_id],true),{input:"@groupfixture",prices:{groupfixture:""}});equal(selectChannelBatch([{...group,state:"suspended"}],[],[group.chat_id],true),[]);});

Deno.test("homepage badge uses a lower bound for full public pages and the exact final-page count",()=>{
 equal(marketPageSize,50)
 equal(marketPageCount(0,0),{count:0,more:false})
 equal(marketPageCount(0,1),{count:1,more:false})
 equal(marketPageCount(0,50),{count:50,more:true})
 equal(marketPageCount(50,7),{count:57,more:false})
})
