// Synthetic driver only. The real W08 transaction, projection, manual order
// owner checks and W06 price functions run untouched. No SDK or connection.
import {createStorefrontReader} from "../../supabase/functions/_shared/w08-storefront-session.ts"
export const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0")
export function fixture(now=1000){
  const owner={userId:id(501),walletAddress:"0:"+"a".repeat(64)}
  const row=(n,kind,title,priceUnits,anchor=false)=>({productId:id(n),kind,title,description:"",
    version:3,listedAt:now-n,state:"listed",priceMode:anchor?"anchored_usdt":"fixed_gram",priceUnits})
  const official=[row(1,"username","@nebula","1050000000",true),row(2,"phone_number","+888 0111 5588","4288000000000"),
    row(3,"gift","Whip Cupcake #123452","8000000000"),row(4,"channel","@sample_channel_0","528000000000"),
    row(5,"group","@design_planet","1380000000",true)]
  const product=(n,type,title,priceTonExact,anchorMicros="0")=>({anchorMicros,version:2,product:{
    id:id(n),type,title,subtitle:"",status:"listed",listingMode:"sale",currency:"TON",deliveryMode:"escrow",priceTonExact,
    productMetadata:{chain_version:"v4-mainnet",v4_anchor_micros:anchorMicros},createdAt:new Date((now-n)*1000).toISOString()}})
  const peer=(n,chat_type,username,price_nano)=>({key:{productId:"peer_"+n,version:2},listedAt:now-n,
    peer:{username,chat_type,price_nano,title:"HIDDEN_UNTRUSTED_AD",reserved:false,ownership_verified:true}})
  const customers=[product(6,"username","@orbit","24.000000001"),product(7,"number","+888 7777 1234","999","1875000000"),
    product(8,"gift","Voodoo Doll #18050","444"),peer(9,"channel","mountain_post","240000000000"),
    peer(10,"supergroup","sample_group_3","320000000000")]
  const officialOrder={orderId:id(91),productId:id(1),version:1,createdAt:now-20,currency:"GRAM",state:"paid",grossNano:"125000000000"}
  const old={...officialOrder,orderId:id(92),productId:id(6),version:null,currency:"TON",createdAt:now-30,
    grossNano:"9007199254740993",buyer_user_id:owner.userId,buyer_wallet_raw:owner.walletAddress}
  const f={owner,official,customers,old,officialOrder,trace:[],actions:[],allowRoutes:true,
    authorize:async()=>owner,now,rate:{source:"synthetic",observedAt:now,expiresAt:now+600,micros:"3000000"}}
  const source={
    acquire:async()=>({
      query:async(sql,args)=>{
        f.trace.push(sql)
        if(sql==="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"||sql==="ROLLBACK")return {rows:[]}
        if(!sql.startsWith("SELECT "))throw Error()
        if(sql.includes("w08_private.catalog("))return {rows:official.map(item=>({item}))}
        if(sql.includes("w07_private.route("))return {rows:f.allowRoutes?args[0].map(item=>({item})):[]}
        if(args[0]!==owner.userId||args[1]!==owner.walletAddress)throw Error()
        const item=sql.includes("w08_private.history(")?officialOrder:sql.includes("FROM public.manual_product_orders")?old:null
        if(!item)throw Error()
        return {rows:args[2]&&args[2]!==item.orderId?[]:[{item}]}
      },
      release:discard=>f.trace.push(discard?"discard":"release")
    }),
    bind:async ()=>({
      releases:official.map(({productId,version})=>({productId,version})),customers:async()=>customers,
      rate:f.rate,policy:{source:"synthetic",maxAgeSeconds:600},clock:()=>f.now,
      verifiedBuyer:()=>f.authorize()
    })
  }
  const reader=createStorefrontReader(source)
  return Object.assign(f,{read:request=>{
    f.actions.push(request.action)
    return reader(request)
  }})
}
