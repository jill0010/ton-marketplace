// Offline build-time fixtures. No private context or runtime DB code in the HTML.
import assert from "node:assert/strict"
import {readSnapshot} from "../../supabase/functions/_shared/w08-storefront-session.ts"
import {catalogView,matchesPreview} from "../../src/lib/unified-storefront.ts"

const spec=[
  ["gift","星月皇冠 #0216",128,"金色星芒环绕紫水晶，收藏编号 0216。","crown",0],
  ["username","@nebula",350,"简短易记的星云主题用户名，适合作为个人主页或社区名称。","at",1],
  ["phone_number","88888886666",880,"尾号 6666，四组连号易于记忆。","sim",3],
  ["channel","@sample_channel_0",528,"摄影与旅行影像频道，收录星空、海岸与城市夜景。","plane",2],
  ["gift","极光蓝钻 #0888",268,"冰蓝色切面映出极光光谱，深海系列第 888 号收藏品。","diamond",1],
  ["bot","Pixel Bot",96,"像素艺术助手，体验机器人商品的展示效果。","bot",4],
  ["group","星球设计社",460,"设计师与插画爱好者交流社区，分享灵感与创作过程。","planet",5],
  ["username","@solar",180,"以阳光为灵感的五字母用户名。","at",3],
  ["phone_number","88877771234",625,"连续四个 7 搭配顺号 1234。","sim",0],
  ["group","@sample_group_3",320,"天文摄影与观星爱好者的交流小组。","planet",1],
  ["channel","山海来信",240,"自然风光摄影与旅行见闻。","plane",5],
  ["gift","玫瑰之心 #1012",156,"玫瑰粉色的水晶爱心，收藏编号 1012。","heart",4],
  ["username","@orbit",410,"围绕轨道与探索主题的五字母用户名。","at",2],
  ["bot","Luna Bot",118,"月相日历工具，展示机器人商品的预览状态。","bot",0],
  ["phone_number","88812348888",710,"尾号 8888 的收藏号码。","sim",2],
  ["gift","日落金钻 #0717",380,"日落时分的金色光芒，限量系列第 717 号。","diamond",3]
]
const uuid=i=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0")
const now=1797933600
const identity={userId:uuid(88),walletAddress:"0:"+"a".repeat(64)}
const customers=[],official=[],bots=[],art={},extra={}
const source=spec.map(([kind,title,amount,description,icon,tone],i)=>{
  const anchored=[0,3,8,12].includes(i)
  const legacy=[1,2,6,10,11,14].includes(i)
  const peer=["channel","group"].includes(kind)
  const productId=legacy&&peer?"peer_"+i:uuid(i)
  const listedAt=now-300*(1+(i*7)%16)
  const priceUnits=String(amount*(anchored?2000000:1000000000))
  const row={productId,kind,title,description,version:1,listedAt,state:"listed",
    priceMode:anchored?"anchored_usdt":"fixed_gram",priceUnits}
  art[productId]={icon,tone}
  extra[productId]=legacy&&!peer?"200000000":"0"
  if(kind==="bot") bots.push({...row,state:"unavailable"})
  else if(!legacy) official.push(row)
  else if(peer) customers.push({key:{productId,version:1},listedAt,peer:{
    chat_type:kind==="group"?"supergroup":"channel",price_nano:priceUnits,username:i===6?"design_planet":"mountain_post",
    title,reserved:false,ownership_verified:true}})
  else customers.push({version:1,anchorMicros:"0",product:{id:productId,title,subtitle:description,status:"listed",
    currency:"GRAM",type:kind==="phone_number"?"number":kind,listingMode:"sale",deliveryMode:"escrow",
    createdAt:new Date(listedAt*1000).toISOString(),priceTonExact:String(amount)}})
  return row
})
const orders=[4,1,7,11].map((i,j)=>({orderId:j===0||j===2?uuid(40+j):"FG-260"+(851-j),productId:source[i].productId,version:1,
  grossNano:String([218,350,180,145][j]*1e9),currency:"GRAM",createdAt:now-(j+1)*86400,
  state:["paid","delivered","review","refunded"][j]}))
const reader={
  acquire:async()=>({
    query:async(sql,values)=>{
      if(sql.startsWith("BEGIN ")||sql==="ROLLBACK")return {rows:[]}
      if(sql.includes("w08_private.catalog"))return {rows:official.map(item=>({item}))}
      if(sql.includes("w08_private.history"))return {rows:orders.filter(o=>!o.orderId.startsWith("FG-")&&(!values[2]||o.orderId===values[2])).map(item=>({item}))}
      if(sql.includes("w07_private.route"))return {rows:values[0].map(item=>({item}))}
      throw Error("Unexpected read")
    },release:discard=>assert.equal(discard,false)
  }),
  bind:async()=>({
    releases:official.map(({productId,version})=>({productId,version})),
    customers:async()=>customers,clock:()=>now,verifiedBuyer:async()=>identity,
    rate:{micros:"2000000",observedAt:now-5,expiresAt:now+60,source:"fixture"},
    policy:{source:"fixture",maxAgeSeconds:60},
    legacyOrders:async(_who,id)=>orders.filter(o=>o.orderId.startsWith("FG-")&&(!id||id===o.orderId)).map(o=>({
      ...o,buyer_user_id:identity.userId,buyer_wallet_raw:identity.walletAddress}))
  })
}
export async function fixtures(){
  const {catalog}=await readSnapshot({action:"catalog"},reader)
  assert.equal(catalog.items.length,source.length-bots.length)
  const indexed=new Map([...catalog.items,...bots].map(p=>[p.productId,p]))
  catalog.items=source.map(p=>indexed.get(p.productId))
  const previews={}
  for(const item of catalogView(catalog,now,"all","","default")){
    const {productId,version,kind}=item.row
    if(kind==="bot")continue
    const detail=await readSnapshot({action:"detail",productId,version},reader)
    assert.deepEqual(detail.item,item.row)
    const extraNano=extra[productId]
    const grossNano=String(item.nano),totalNano=String(item.nano+BigInt(extraNano))
    const reference="DEMO-"+productId.slice(-4)
    assert.ok(matchesPreview(item,{productId,version,currency:"GRAM",network:"TON mainnet",
      grossNano,extraNano,totalNano,reference,orderId:reference,recipient:"0:"+"b".repeat(64),
      issuedAt:now,expiresAt:now+35},now))
    // No valid receiving address, live reference or wallet payload goes to the viewer.
    previews[productId]={version,extraNano,totalNano,reference}
  }
  const history=await readSnapshot({action:"orders"},reader)
  assert.deepEqual(history.orders,orders)
  for(const o of orders)assert.deepEqual((await readSnapshot({action:"order",orderId:o.orderId},reader)).order,o)
  return {catalog,art,previews,orders,featured:[4,0,11].map(i=>source[i].productId)}
}
