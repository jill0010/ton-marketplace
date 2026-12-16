import {channelBatchLimit,selectChannelBatch,filterSavedChannels,prepareChannelBatch,nanoPriceInput,validBatchPrice} from "../src/lib/offchain-asset-selection.ts"
function equal(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
const rows=Array.from({length:13},(_,i)=>({chat_id:String(-i-1),username:"channel"+i,title:"Title "+i,state:i===0?"listed":i===1?"suspended":i===2?"delisted":"draft",price_nano:"1234567890"}))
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
