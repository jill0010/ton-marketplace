import {test} from "node:test"
import assert from "node:assert/strict"
import {fixture,id} from "./reader-source.mjs"
import {gram} from "../../src/lib/unified-storefront.ts"
import {initialFilters} from "../../src/lib/market-filters.ts"
import {productLink,readCatalog,readItem,samePrice,selectionFor,peerPage} from "../../src/lib/storefront-reader.ts"
import {priceOfficial} from "../../supabase/functions/_shared/w06-official-quotes.ts"
const project=async f=>readCatalog((await f.read({action:"catalog"})).catalog)
const sale={productId:id(1),version:3}
test("five released kinds per source, same exact GRAM on cards, details and fresh review",async()=>{
  const f=fixture()
  const {products,peers}=await project(f)
  assert.equal(products.length,6)
  assert.equal(peers.length,4)
  assert.doesNotMatch(JSON.stringify([products,peers]),/UNTRUSTED|seller|wallet|escrow|deliveryMode|999"/i)
  for(const entry of [...products,...peers]){
    const peer=entry.source==="snapshot"
    const key=peer?entry.selection:selectionFor(entry.id,new URL(productLink(entry),"https://example.invalid").search)
    const {item}=await readItem(f.read,key,peer)
    assert.equal(peer?BigInt(entry.price_nano):entry.readGram,peer?item.nano:gram(item.nano))
    assert.ok(samePrice(item,(await readItem(f.read,key,peer)).item))
    if(!key.productId.startsWith("peer_"))assert.equal(priceOfficial(item.row,f.now,f.rate,{source:"synthetic",maxAgeSeconds:600}).grossNano,String(item.nano))
    await assert.rejects(readItem(f.read,key,!peer))
  }
  assert.equal(products.find(x=>x.id===id(7)).readGram,"625")
  assert.equal(products.find(x=>x.id===id(6)).readGram,"24.000000001")
  assert.ok(f.trace.every(s=>/^(BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY$|SELECT |ROLLBACK$|release$)/.test(s)))
  assert.equal(f.trace.filter(x=>x==="ROLLBACK").length,f.actions.length)
})
test("W06 rounding, source repricing, stale observation and fixed fallback isolation",async()=>{
  const f=fixture()
  f.official[0].priceUnits="1000000"
  const get=async()=>(await readItem(f.read,sale,false)).item
  const first=await get()
  assert.equal(first.nano,333333334n)
  f.rate.micros="2500000"
  assert.equal(samePrice(first,await get()),false)
  f.now=f.rate.expiresAt
  const stale=await get()
  assert.equal(stale.nano,null)
  assert.equal(samePrice(stale,stale),false)
  assert.equal((await project(f)).products.find(x=>x.id===id(2)).readGram,"4288")
  assert.equal((await project(f)).products.find(x=>x.id===id(7)).readGram,null)
})
test("no fallback on stale selection, route collision, ambiguous peer or closed Bot",async()=>{
  const f=fixture()
  for(const s of ["","?w08Version=0","?w08Version=3&w08Version=4","?w08Version=01","?w08Version=9007199254740993"])assert.equal(selectionFor(id(1),s),null)
  await assert.rejects(readItem(f.read,{...sale,version:4},false))
  f.allowRoutes=false
  f.customers[0].product.deliveryMode="manual"
  await assert.rejects(readItem(f.read,{productId:id(6),version:2},false))
  f.customers[3].peer.username="SAMPLE_CHANNEL_0"
  await assert.rejects(project(f))
  f.customers[3].peer.chat_type="bot"
  assert.equal((await project(f)).peers.length,3)
  f.official[0].kind="bot"
  assert.deepEqual(await f.read({action:"catalog"}),{action:"hold"})
})
test("complete peer snapshot filters before pagination, including a match past offset 50",async()=>{
  const f=fixture()
  for(let i=0;i<55;i++)f.customers.push({key:{productId:"peer_extra"+i,version:1},listedAt:100,
    peer:{...f.customers[3].peer,username:"example_"+i}})
  const {peers,market}=await project(f)
  const page=(q,offset)=>peerPage(peers,market,"peers",q,initialFilters,offset)
  assert.equal(page("",50).items.length,9)
  assert.equal(page("@EXAMPLE_54",0).items.length,1)
  assert.equal(page("HIDDEN",0).matched,0)
})
test("paid snapshots stay immutable, selected by verified principal twice, never repriced",async()=>{
  const f=fixture()
  f.official.length=f.customers.length=0
  f.rate=null
  const get=()=>f.read({action:"orders"})
  const {orders}=await get()
  assert.equal(orders.length,2)
  assert.equal(orders[0].version,1)
  assert.equal(orders[1].version,null)
  assert.equal(orders[1].currency,"TON")
  assert.equal(gram(BigInt(orders[1].grossNano)),"9007199.254740993")
  assert.doesNotMatch(JSON.stringify(orders),/wallet|buyer|recipient|reference/i)
  assert.deepEqual((await f.read({action:"order",orderId:f.old.orderId})).order,orders[1])
  assert.ok(!f.trace.some(s=>s.includes("catalog")))
  f.authorize=async()=>null
  assert.equal((await get()).action,"hold")
  let n=0
  f.authorize=async()=>++n===1?f.owner:{...f.owner,userId:id(7)}
  assert.equal((await get()).action,"hold")
  f.authorize=async()=>f.owner
  f.old.buyer_wallet_raw="0:"+"b".repeat(64)
  assert.equal((await get()).action,"hold")
})
test("only the public handle crosses the boundary for a channel or group",async()=>{
  const f=fixture()
  f.official[3].description="HIDDEN_UNTRUSTED_AD"
  delete f.customers[3].peer.username
  const {catalog}=await f.read({action:"catalog"})
  assert.ok(!catalog.items.some(x=>x.productId==="peer_9"))
  assert.doesNotMatch(JSON.stringify(catalog),/HIDDEN_UNTRUSTED_AD|@undefined/)
  assert.equal(catalog.items.find(x=>x.productId==="peer_10").title,"@sample_group_3")
  f.official[3].title="HIDDEN_UNTRUSTED_AD"
  assert.equal((await f.read({action:"catalog"})).action,"hold")
})
