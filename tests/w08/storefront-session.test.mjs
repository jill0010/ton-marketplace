import {test} from "node:test"
import assert from "node:assert/strict"
import {readSnapshot} from "../../supabase/functions/_shared/w08-storefront-session.ts"
import {route} from "../../preview/w08/routes.ts"

test("read-only session pins reads and releases without extending the lease",async()=>{
  const trace=[]
  let retained
  const source={
    acquire:async()=>({
      query:async(sql,params)=>{trace.push(sql);assert.ok(Array.isArray(params));return {rows:[]}},
      release:bad=>trace.push(bad)
    }),
    bind:async query=>{
      retained=query
      return {customers:async()=>{await query("customer loader",[]);return []},clock:()=>100,releases:[]}
    }
  }
  const value=await readSnapshot({action:"catalog"},source)
  assert.deepEqual(value,{action:"catalog",catalog:{items:[],rate:null,now:100}})
  assert.match(trace[0],/REPEATABLE READ READ ONLY/)
  assert.match(trace[1],/w08_private.catalog/)
  assert.deepEqual(trace.slice(2),["customer loader","ROLLBACK",false])
  await assert.rejects(()=>retained("late",[]),/Expired/)
  trace.length=0
  const failed=await readSnapshot({action:"orders"},{...source,bind:async()=>{throw Error("private")}})
  assert.deepEqual(failed,{action:"hold"})
  assert.deepEqual(trace.slice(1),["ROLLBACK",true])
})
test("offline route compatibility and no escape into active checkout",()=>{
  assert.equal(route("#/?category=number").category,"phone_number")
  assert.equal(route("#/catalog?category=group").category,"group")
  assert.equal(route("#/product/id-123").id,"id-123")
  assert.equal(route("#/orders/old").page,"order")
  for(const h of ["#/admin/products","#/product/a/b","#/pay","#https://example.invalid"])assert.equal(route(h).page,"missing")
})

test("existing username route resolves one exact, currently listed username only",()=>{
  const p={kind:"username",title:"@abc_1",state:"listed",productId:"first"}
  const read=rows=>route("#/username/ABC_1",rows)
  assert.equal(read([p]).id,"first")
  for(const rows of [[{...p,state:"delisted"}],[{...p,kind:"channel"}],
    [p,{...p,productId:"other"}],[{...p,title:"@abcX1"}]])assert.equal(read(rows).page,"missing")
})

test("manual order compatibility never substitutes today's version or exposes private fields",async()=>{
  const {manualHistory}=await import("../../supabase/functions/_shared/w08-manual-history.ts")
  const buyer={userId:"00000000-0000-4000-8000-000000000003",walletAddress:"0:"+"1".repeat(64)}
  const order={orderId:"00000000-0000-4000-8000-000000000001",productId:"00000000-0000-4000-8000-000000000002",
    state:"delivered",currency:"TON",version:null,grossNano:"9007199254740993",createdAt:100}
  let record={...order,buyer_user_id:buyer.userId,buyer_wallet_raw:buyer.walletAddress,admin_note:"private"}
  const source={
    acquire:async()=>({release:()=>{},query:async(sql,values)=>{
      if(!sql.includes("public.manual_product_orders"))return {rows:[]}
      assert.deepEqual(values,[buyer.userId,buyer.walletAddress,order.orderId])
      return {rows:[{item:record}]}
    }}),
    bind:async query=>({verifiedBuyer:async()=>buyer,legacyOrders:manualHistory(query)})
  }
  const read=()=>readSnapshot({action:"order",orderId:order.orderId},source)
  assert.deepEqual(await read(),{action:"order",order})
  const original=record
  for(const changed of [{buyer_user_id:order.productId},{buyer_wallet_raw:"0:"+"2".repeat(64)},
    {version:1},{orderId:order.productId},{grossNano:"100.1"},{currency:"USDT"}]){
    record={...original,...changed}
    assert.deepEqual(await read(),{action:"hold"})
  }
})
