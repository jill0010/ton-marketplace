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
