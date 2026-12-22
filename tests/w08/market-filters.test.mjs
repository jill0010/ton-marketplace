import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import test from "node:test"
import {listingEnd,filterMarket,initialFilters,matchesAssetTab,selectStatus,sorts,statuses} from "../../src/lib/market-filters.ts"

const facts=[
  {key:"b",number:"8881277",listedAt:20,price:9007199254740993n},
  {key:"c",number:"8881234",listedAt:10,price:9007199254740992n},
  {key:"a",number:"8885111",listedAt:30,price:9007199254740994n},
].map(item=>({...item,category:"number",status:"sale"}))
const apply=(ordered,opts={},category="number",rows=ordered.map(f=>f.key).reverse())=>
  filterMarket(rows,x=>x,{ordered,now:100},category,{...initialFilters,...opts})

test("Hot and Recommended preserve supplied positions through search and digit filtering",()=>{
  assert.deepEqual(statuses,["hot","auction","sold","sale"])
  assert.deepEqual(sorts,["high","low","recent","ending"])
  assert.deepEqual(initialFilters,{status:"hot",sort:"recommended",digits:"include"})
  assert.deepEqual(apply(facts),["b","c","a"])
  assert.deepEqual(apply(facts,{digits:"exclude"}),["b","a"])
  assert.deepEqual(apply(facts,{digits:"exclude",sort:"high",status:"sale"},"number",["b","c"]),["b"])
  assert.deepEqual(apply(facts,{digits:"exclude",sort:"high",status:"sale"}),["a","b"])
  assert.deepEqual(apply([...facts,facts[0]]),[])
  assert.deepEqual(apply([],{},"number",["b"]),[])
  assert.deepEqual(apply(facts.map(f=>({...f,category:"gift"})),{digits:"exclude"},"gift"),["b","c","a"])
})
test("Hot re-selection restores the supplied order without changing digit criteria",()=>{
  const manual={...initialFilters,digits:"exclude",sort:"high"}
  const sale=selectStatus(manual,"sale")
  assert.deepEqual(apply(facts,sale),["a","b"])
  for(const from of [manual,sale]){
    const hot=selectStatus(from,"hot")
    assert.equal(hot.sort,"recommended")
    assert.deepEqual(apply(facts,hot),["b","a"])
  }
})
test("combined peer tab preserves source order and excludes Bots",()=>{
  const types=["channel","bot","supergroup","channel","bot"]
  const select=tab=>types.filter(type=>matchesAssetTab(type,tab))
  assert.deepEqual(select("all"),types)
  assert.deepEqual(select("peers"),["channel","supergroup","channel"])
  assert.deepEqual(select("bot"),["bot","bot"])
  assert.equal(matchesAssetTab(undefined,"peers"),false)
})
test("price ordering uses snapshot nano units, null last and stable ties",()=>{
  const rows=[...facts,{...facts[1],key:"d",price:null}]
  assert.deepEqual(apply(rows,{sort:"high"}),["a","b","c","d"])
  assert.deepEqual(apply(rows,{sort:"low"}),["c","b","a","d"])
  assert.deepEqual(apply(facts,{sort:"recent"}),["a","b","c"])
  assert.deepEqual(apply(facts.map(f=>({...f,price:1n,listedAt:1})),{sort:"high"}),["a","b","c"])
})
test("sale, display, auctions and settlement remain distinct, no inferred deadlines",()=>{
  const make=(key,status,endsAt)=>({...facts[0],key,status,endsAt})
  const rows=[make("sold","sold",70),make("old","auction",100),make("open","auction",125),
    make("missing","auction"),make("fixed","sale"),make("timed","sale",120),
    make("expired","sale",90),make("view","display")]
  assert.deepEqual(apply(rows),["open","fixed","timed","view"])
  assert.deepEqual(apply(rows,{status:"sale"}),["fixed","timed"])
  assert.deepEqual(apply(rows,{status:"auction"}),["open"])
  assert.deepEqual(apply(rows,{status:"sold"}),["sold"])
  assert.deepEqual(apply(rows,{sort:"ending"}),["timed","open"])
  assert.deepEqual(apply(rows,{status:"sold",sort:"ending"}),[])
  assert.deepEqual(apply(rows.map(f=>({...f,category:"offchain"})),{status:"auction"},"offchain"),[])
  assert.deepEqual(apply(facts,{sort:"ending"}),[])
})
test("only valid public listing deadlines in Unix seconds are eligible",()=>{
  const fact={...facts[0],endsAt:1797933720}
  const now=1797933600
  for(const status of ["sale","auction"])assert.equal(listingEnd({...fact,status},now),fact.endsAt)
  for(const status of ["display","sold"])assert.equal(listingEnd({...fact,status},now),undefined)
  for(const endsAt of [null,undefined,NaN,Infinity,now-1,now,now+0.5,"1797933720",1797933720000]){
    assert.equal(listingEnd({...fact,endsAt},now),undefined)
  }
  assert.equal(listingEnd({...fact,category:"offchain",status:"auction"},now),undefined)
  assert.equal(listingEnd({...fact,endsAt:undefined,expiresAt:now+120},now),undefined)
  assert.equal(listingEnd(fact,NaN),undefined)
})
test("filter labels available in all existing languages",()=>{
  const copy=JSON.parse(readFileSync(new URL("../../src/lib/public-ui-copy.json",import.meta.url),"utf8"))
  for(const label of ["Hot Usernames","Hot Numbers","Hot Gifts","Hot Assets","On auction","Sold","For sale",
    "Premium","Collectible Gifts","{time} left","Collectible Usernames","Collectible Numbers","Groups/Channels","Trading not yet available","Sort by","Price high to low","Price low to high","Recently listed","Ending soon","Include 4","Exclude 4"]){
    for(const lang of ["en","zh","zh-TW","ru","ar","ja","fr","es"])assert.ok(copy[label]?.[lang],label+" "+lang)
  }
})
