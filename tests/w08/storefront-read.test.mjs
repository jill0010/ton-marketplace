import {test} from "node:test"
import assert from "node:assert/strict"
import {readStorefront} from "../../supabase/functions/_shared/w08-storefront-read.ts"
import {catalogView} from "../../src/lib/unified-storefront.ts"

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0")
const buyer={userId:id(1),walletAddress:"0:"+"a".repeat(64)}
const row={productId:id(2),version:3,kind:"gift",title:"Gift",description:"sample",listedAt:60,
  state:"listed",priceMode:"anchored_usdt",priceUnits:"1000000",grant:"SECRET"}
const customer={product:{id:id(3),title:"88812345678",type:"number",subtitle:"number",listingMode:"sale",
  priceTonExact:"0.333333333",currency:"TON",status:"listed",deliveryMode:"escrow",
  createdAt:new Date(80000).toISOString(),sellerWalletRaw:"SECRET"},version:8,anchorMicros:"0"}
const peer={key:{productId:"peer_1",version:3},listedAt:75,peer:{title:"Group",chat_type:"supergroup",
  username:"sample",ownership_verified:true,reserved:false,price_nano:"201"}}
const order={orderId:id(5),productId:id(2),version:1,createdAt:50,currency:"GRAM",state:"paid",
  grossNano:"9007199254740993",recipient:"SECRET"}
const old={...order,orderId:"old-1",productId:id(3),state:"delivered",buyer_user_id:buyer.userId,
  buyer_wallet_raw:buyer.walletAddress,createdAt:40}
function deps(overrides={}){
  return {
    releases:[{productId:row.productId,version:row.version}],customers:async()=>[customer,peer],
    clock:()=>100,rate:{source:"test",observedAt:90,expiresAt:140,micros:"3000000"},
    policy:{source:"test",maxAgeSeconds:20},verifiedBuyer:async()=>buyer,
    legacyOrders:async(_buyer,key)=>key && key!==old.orderId?[]:[old],
    query:async(text,params)=>{
      if(text.includes("w08_private.catalog(")){
        assert.deepEqual(params,[JSON.stringify({[row.productId]:3})])
        return [{item:row}]
      }
      if(text.includes("w07_private.route(")) return params[0].map(item=>({item}))
      assert.match(text,/history\(\$1::uuid,\$2::text,\$3::uuid\)/)
      assert.deepEqual(params.slice(0,2),[buyer.userId,buyer.walletAddress])
      return params[2] && params[2]!==order.orderId?[]:[{item:order}]
    },...overrides
  }
}
const get=(action,props={},options={})=>readStorefront({action,...props},deps(options))
const hold={action:"hold"}

test("mixed public contract, exact rate, same layout inputs and no private properties",async()=>{
  const {catalog}=await get("catalog")
  assert.deepEqual(catalog.items.map(p=>p.kind),["phone_number","group","gift"])
  assert.deepEqual(catalog.rate,{observedAt:90,validUntil:110,micros:"3000000"})
  assert.deepEqual(catalogView(catalog,100,"all","","price-asc").map(x=>x.nano),[201n,333333333n,333333334n])
  assert.doesNotMatch(JSON.stringify(catalog),/SECRET|buyer|deliveryMode|evidence|grant|source|wallet/i)
  assert.equal((await get("detail",{productId:id(2),version:3})).item.title,"Gift")
  assert.deepEqual(await get("detail",{productId:id(2),version:2}),hold)
  assert.equal((await get("catalog",{}, {clock:()=>110})).catalog.rate,null)
})

test("legacy and official admission stay separate; missing metadata never fabricates fixed terms",async()=>{
  const customers=async()=>[
    {...customer,anchorMicros:undefined},
    ...[{listingMode:"auction"},{status:"sold"}].map(extra=>({...customer,product:{...customer.product,...extra}})),
    ...[{reserved:true},{ownership_verified:false},{chat_type:"bot"}].map(extra=>({...peer,peer:{...peer.peer,...extra}}))
  ]
  assert.equal((await get("catalog",{},{customers})).catalog.items.length,1)
  const manual={...customer,anchorMicros:"1000000",product:{...customer.product,deliveryMode:"manual",
    productMetadata:{chain_version:"v4-mainnet",v4_anchor_micros:"1000000"}}}
  const same=(await get("catalog",{},{customers:async()=>[manual]})).catalog
  assert.equal(same.items[0].priceMode,"anchored_usdt")
  assert.equal(same.items[0].priceUnits,row.priceUnits)
  const query=async text=>text.includes("route(")?[]:[{item:row}]
  assert.ok(!(await get("catalog",{},{query})).catalog.items.some(p=>p.productId===id(3)))
  for(const delta of [{kind:"bot"},{state:"delisted"},{version:4},{productId:id(3)}])
    assert.deepEqual(await get("catalog",{},{query:async()=>[{item:{...row,...delta}}]}),hold)
})

test("buyer reads immutable official and compatible old orders without a listing lookup",async()=>{
  const {orders}=await get("orders",{},{customers:()=>{throw Error("no catalog dependency")}})
  assert.deepEqual(orders.map(o=>o.state),["paid","delivered"])
  assert.doesNotMatch(JSON.stringify(orders),/SECRET|buyer|wallet|recipient/i)
  assert.equal(orders[0].grossNano,"9007199254740993")
  assert.equal(orders[0].version,1)
  for(const expected of orders) assert.deepEqual((await get("order",{orderId:expected.orderId})).order,expected)
  assert.deepEqual(await get("order",{orderId:id(99)}),hold)
})

test("deny identity swaps, ambiguous history, request-supplied scope and provider errors",async()=>{
  let calls=0
  for(const options of [
    {verifiedBuyer:async()=>null},
    {verifiedBuyer:async()=>++calls===1?buyer:{...buyer,userId:id(9)}},
    {legacyOrders:async()=>[{...old,buyer_wallet_raw:"0:"+"f".repeat(64)}]},
    {legacyOrders:async()=>[{...old,buyer_user_id:id(9)}]},
    {legacyOrders:async()=>[{...old,orderId:order.orderId}]},
    {query:async()=>{throw Error("SECRET")}}
  ]) assert.deepEqual(await get("orders",{},options),hold)
  for(const req of [{action:"orders",userId:id(9)},{action:"catalog",releases:[]},
    {action:"detail",productId:id(2),version:3,wallet:"0:"+"a".repeat(64)},{action:"pay"}])
    assert.deepEqual(await readStorefront(req,deps()),hold)
})
