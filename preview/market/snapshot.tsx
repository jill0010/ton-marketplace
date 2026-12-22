import {catalogView,gram,type Catalog,type OrderSummary} from "../../src/lib/unified-storefront"
import {TelegramConnectIcon,telegramConnect,tonConnect} from "../../src/components/FragmentConnectStyle"

declare const SNAPSHOT:{catalog:Catalog & {now:number};orders:OrderSummary[]
  previews:Record<string,{version:number;totalNano:string;extraNano:string;reference:string}>}
export const {catalog,orders,previews}=SNAPSHOT
export const views=catalogView(catalog,catalog.now,"all","","default")
const publicPeers=views.filter(({row,nano})=>nano!==null && ["bot","channel","group"].includes(row.kind))
export const peers=publicPeers.map(({row,nano},i)=>{
  const customer=row.productId.startsWith("peer_")
  const username=customer?row.description.replace(/^@/,""):"sample_"+row.kind+"_"+i
  return {source:customer?"customer":"manual",...(customer?{chat_id:"-"+(500+i)}:{}),
    chat_type:row.kind==="group"?"supergroup":row.kind,username,title:row.title,
    price_nano:String(nano),checked_at:new Date(row.listedAt*1000).toISOString(),
    reserved:false,ownership_verified:row.state==="listed"}
})
export function peerId(index:number){
  return publicPeers[index]?.row.productId
}
// The synthetic service order is illustrative only. No client-side scoring,
// artificial sales, auction states or deadlines.
export const market:import("../../src/lib/market-filters").MarketSnapshot={
  now:catalog.now,
  ordered:views.map(({row,nano})=>{
    const peer=peers[publicPeers.findIndex(x=>x.row.productId===row.productId)]
    return {key:peer?.username??row.productId,listedAt:row.listedAt,price:nano,
      category:row.kind==="phone_number"?"number":row.kind==="username"||row.kind==="gift"?row.kind:"offchain",
      number:row.kind==="phone_number"?row.title:undefined,
      status:row.state==="listed"?"sale":"display"}
  })
}
// Only the HomePage display fields are projected. Never invent a payment route.
const products=views.flatMap(({row,nano,anchor})=>{
  if(nano===null||row.state!=="listed"||!["phone_number","username","gift"].includes(row.kind))return []
  return [{id:row.productId,title:row.title,type:row.kind==="phone_number"?"number":row.kind,
    subtitle:row.description,priceTonExact:gram(nano),createdAt:new Date(row.listedAt*1000).toISOString(),
    status:"listed",listingMode:"sale",currency:"GRAM",imageUrl:null,
    productMetadata:anchor?{chain_version:"v4-mainnet",v4_anchor_micros:row.priceUnits}:{}}]
})
export const getCachedListedProducts=()=>products
export const getListedProducts=async()=>products

// Build-only substitutes for the original clients. Reject every other operation.
export const supabase={
  rpc:async()=>({data:null,error:true}),
  functions:{invoke:async(name:string,{body}:{body:Record<string,unknown>})=>{
    if(name==="v4-offchain-catalog"&&body.unified===true && body.kind==="all" &&
       body.query===""&&body.offset===0 && peers.length<50)
      return {data:{success:true,available:true,unified:true,total:peers.length,matched:peers.length,items:peers}}
    if(name==="marketplace-v2-state"&&body.action==="v4-unified-rate"&&catalog.rate)
      return {data:{success:true,chain_version:"v4-mainnet",network_global_id:-239,
        rate_micros:catalog.rate.micros,expires_at:Math.floor(Date.now()/1000)+65}}
    throw Error("Offline fixture only")
  }}
}
export const adsCall=async({action}:{action:string})=>{
  if(action==="display")return {items:[]}
  throw Error("Ads offline")
}
export const guestAdsCall=adsCall
export const useVerifiedTonWallet=()=>({isWalletVerified:false})
// Preserve the original disconnected controls. There is no authentication client.
export function ConnectTelegramButton(){
  return <div className="relative"><button disabled type="button" className={telegramConnect} translate="no">
    <TelegramConnectIcon/><span>Connect Telegram</span></button></div>
}
export function ConnectTonButton(){
  return <div className="relative"><button disabled type="button" className={tonConnect}>
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 5.2h17L12 20.3 3.5 5.2Z"/><path d="M12 5.2v15.1"/>
    </svg><span translate="no">Connect TON</span></button></div>
}
