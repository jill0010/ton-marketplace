import {auctionResources} from "../../preview/market/auction-resources.ts"
import test from "node:test"
import assert from "node:assert/strict"
import {usernameCopy,usernameDaySuffix} from "../../src/lib/username-copy.ts"
import {dialogCopy} from "../../preview/market/username-dialog-copy.ts"
import {acceptsAuctionBid,bidValues,usdReference,usernameActions} from "../../src/lib/username-view.ts"

const permissions={trade:true,offer:true,share:true,contact:true,watch:true}
const sale={kind:"sale",amount:350000000000n,acceptOffers:true,fixed:true}
const view={state:sale,verified:true,now:25,permissions}
const auction={kind:"auction",end:40}
const actions=state=>usernameActions({...view,state})
test("username sale gates, deadline and seller preference",()=>{
  assert.deepEqual(actions(sale),{primary:"buy",auxiliary:["offer","contact","share"],watch:true,remaining:0,expired:false})
  assert.deepEqual(actions({...sale,acceptOffers:false}).auxiliary,["contact","share"])
  assert.equal(actions({...sale,end:40}).remaining,15)
  for(const end of [NaN,-1,0,25,Infinity,253402300800]){
    const a=actions({...sale,end})
    assert.ok(a.expired&&!a.primary&&!a.remaining&&!a.auxiliary.includes("offer"))
  }
  assert.equal(actions({...sale,amount:0n}).primary,null)
  assert.equal(usernameActions({...view,verified:false}).primary,null)
  assert.equal(usernameActions({...view,permissions:{...permissions,trade:false}}).primary,null)
})
test("auction requires an end, never a private offer, sold actions require permission",()=>{
  assert.equal(actions(auction).primary,"bid")
  assert.deepEqual(actions(auction).auxiliary,["contact","share"])
  for(const end of [25,undefined])assert.equal(actions({...auction,end}).primary,null)
  const state={kind:"sold"}
  assert.deepEqual(actions(state),{primary:null,auxiliary:["contact","share"],remaining:0,expired:false,watch:true})
  assert.deepEqual(usernameActions({...view,state,permissions:{...permissions,share:false,contact:false}}).auxiliary,[])
})
test("existing auction nanounit rounding, configured percentage and minimum step",()=>{
  const terms={opening:"1",highest:"11365000000000",stepBps:500,minimumStep:"10000000"}
  assert.deepEqual(bidValues(terms),{high:11365000000000n,minimum:11933250000000n,step:568250000000n,percent:5})
  assert.deepEqual(bidValues({...terms,highest:"101",minimumStep:"1",stepBps:250}),{high:101n,minimum:104n,step:3n,percent:2.5})
  assert.equal(bidValues({...terms,highest:"101"}).step,10000000n)
  assert.throws(()=>bidValues({...terms,stepBps:0}))
})
test("USD reference is optional, separate from the sale price, and time bounded",()=>{
  const q={micros:710000n,observedAt:20,validUntil:35}
  assert.equal(usdReference(sale.amount,q,20),"~$248.50")
  for(const now of [0,19,35,NaN])assert.equal(usdReference(sale.amount,q,now),null)
  assert.equal(usdReference(sale.amount,undefined,25),null)
  assert.equal(usdReference(sale.amount,{...q,micros:0n},25),null)
})

test("username review keeps sold permissions independent and denies expired actions",()=>{
  const state={kind:"sold"}
  for(const key of ["share","contact"]){
    const allowed={...permissions,share:false,contact:false,[key]:true}
    const result=usernameActions({...view,state,permissions:allowed})
    assert.deepEqual(result.auxiliary,[key])
    assert.equal(result.primary,null)
    assert.equal(result.remaining,0)
  }
  for(const state of [{...sale,end:view.now},{...auction,end:view.now}]){
    const result=actions(state)
    assert.equal(result.expired,true)
    assert.equal(result.primary,null)
    assert.equal(result.remaining,0)
    assert.deepEqual(result.auxiliary,["share"])
  }
})
test("second auction fixture uses the same next-bid and USD reference functions",()=>{
  const terms={opening:"10000000000000",highest:"11365000000000",minimumStep:"10000000",stepBps:250}
  const {step,minimum,percent}=bidValues(terms)
  assert.equal(percent,2.5)
  assert.equal(step,284125000000n)
  assert.equal(minimum,11649125000000n)
  assert.equal(usdReference(minimum,{micros:710000n,observedAt:20,validUntil:35},21),"~$8,270.88")
})

test("username labels retain the literal asterisks and the transaction date is supplied separately",()=>{
  const t=usernameCopy("en")
  assert.equal(t("buyFor"),"Buy for")
  assert.equal(t("buy"),"Buy")
  assert.equal(t("salePrice"),"Sell Price *")
  assert.equal(t("fixed"),"* The owner of this asset is ready to sell it for this price without an auction.")
  assert.equal(t("watch"),"Subscribe to updates")
  assert.equal(t("bought"),"Purchased on")
  assert.equal(dialogCopy("en")("learn"),"Learn More")
})

test("username timer uses the day count for English inflection and preserves other locales",()=>{
  assert.equal(usernameCopy("en")("left"),"Ends in")
  for(const [days,expected] of [[0,"0 days"],[1,"1 day"],[6,"6 days"],[21,"21 days"]]){
    assert.equal(days+usernameDaySuffix("en",days),expected)
  }
  for(const locale of ["ru","zh","zh-TW","ar","es","fr","ja"]){
    assert.equal(usernameDaySuffix(locale,1),usernameCopy(locale)("days"))
  }
})

test("all eight languages cover the username sale and auction guide",()=>{
  for(const locale of ["en","ru","zh","zh-TW","ar","es","fr","ja"]){
    const t=usernameCopy(locale),d=dialogCopy(locale)
    assert.ok(t("watch").trim())
    assert.match(t("salePrice"),/ \*$/)
    assert.match(t("fixed"),/^\* /)
    for(const key of ["use","prepare","walletSetup","fund","qualify","howBid","rule","opening",
      "floor","reserve","submitBid","endTitle","extend","refund","delivery","learn","close"])
      assert.ok(d(key)?.trim(),locale+" "+key)
  }
})

test("translated auction links use only approved public resources and the assets route",()=>{
  assert.deepEqual(Object.values(auctionResources).map(url=>new URL(url).origin).sort(),
    ["https://t.me","https://telegram.org","https://ton.app","https://tonkeeper.com"])
  for(const locale of ["en","ru","zh","zh-TW","ar","es","fr","ja"]){
    const d=dialogCopy(locale)
    const text=["use","walletSetup","fund","delivery"].map(d).join(" ")
    const links=[...text.matchAll(/\[(\w+)\|([^\]]+)\]/g)]
    assert.deepEqual(links.map(m=>m[1]).sort(),[...Object.keys(auctionResources),"assets"].sort(),locale)
    assert.ok(links.every(m=>m[2].trim()))
    if(locale!=="en")assert.equal(usernameCopy(locale)("buyFor"),usernameCopy(locale)("buy"))
  }
})

test("username countdown recomputes from the deadline across rollovers and missed ticks",()=>{
  const end=200000
  for(const state of [{...sale,end},{...auction,end}]){
    for(const left of [86401,86400,86399,3601,3600,3599,61,60,59,10,9,1,0,-60]){
      const result=usernameActions({...view,state,now:end-left})
      assert.equal(result.remaining,Math.max(0,left))
      assert.equal(result.expired,left<=0)
      assert.equal(!!result.primary,left>0)
    }
  }
})

const termsWithBuy={opening:"3000000000000",highest:"3756000000000",minimumStep:"10000000",stepBps:500,buyNow:"25888000000000"}
test("collectible buyout comes only from a valid eligible auction",()=>{
  const state={...auction,terms:termsWithBuy}
  assert.equal(actions(state).buyNow,25888000000000n)
  assert.equal(actions(state).primary,"bid")
  assert.deepEqual(actions(state).auxiliary,["contact","share"])
  for(const buyNow of [undefined,null,"","broken","-1","0","3000000000000","3756000000000","1000000000000000001"]){
    const result=actions({...auction,terms:{...termsWithBuy,buyNow}})
    assert.equal(result.buyNow,undefined)
    assert.equal(result.primary,"bid")
  }
  for(const patch of [{verified:false},{permissions:{...permissions,trade:false}},{now:40}]){
    const result=usernameActions({...view,state,...patch})
    assert.equal(result.buyNow,undefined)
    assert.equal(result.primary,null)
  }
})
test("collectible ordinary bids must fit the permitted interval, with exact nano precision",()=>{
  const min=bidValues(termsWithBuy).minimum,cap=BigInt(termsWithBuy.buyNow)
  assert.equal(min,3943800000000n)
  assert.equal(acceptsAuctionBid(termsWithBuy,min-1n),false)
  assert.equal(acceptsAuctionBid(termsWithBuy,min),true)
  assert.equal(acceptsAuctionBid(termsWithBuy,cap-1n),true)
  assert.equal(acceptsAuctionBid(termsWithBuy,cap),false)
  assert.equal(acceptsAuctionBid({...termsWithBuy,buyNow:null},cap),true)
  const terms={...termsWithBuy,buyNow:String(min)}
  assert.equal(actions({...auction,terms}).primary,null)
  assert.equal(actions({...auction,terms}).buyNow,min)
})
test("collectible number copy and auction preview labels are localized",()=>{
  for(const locale of ["en","ru","zh","zh-TW","ar","es","fr","ja"]){
    const t=usernameCopy(locale),d=dialogCopy(locale)
    assert.ok(t("number")&&t("numberUse").includes("SIM")&&d("buyNow")&&d("total"),locale)
  }
  assert.equal(usernameCopy("en")("number"),"Collectible Number")
  assert.equal(usernameCopy("en")("numberUse"),"This collectible number can be used to create a Telegram account not tied to a SIM card.")
})
