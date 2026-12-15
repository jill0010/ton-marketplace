import {useEffect,useState} from "react"
import {supabase} from "./supabase"
import {retainUnchangedPublicLayout} from "./language-pack-stability"
export const HEADER_IDS=["channels","premium","ads"] as const
export const FOOTER_IDS=["auctions","about","terms","privacy","support"] as const
export type LayoutConfig={density:"compact"|"standard"|"relaxed";header:typeof HEADER_IDS[number][];footer:typeof FOOTER_IDS[number][];brand_line:boolean}
export const DEFAULT_LAYOUT:LayoutConfig={"density":"standard","header":["channels","premium","ads"],"footer":["auctions","about","terms","privacy","support"],"brand_line":true}
const permutation=(v:unknown,allowed:readonly string[])=>Array.isArray(v)&&v.length===allowed.length&&allowed.every(k=>v.includes(k))
export function validLayout(v:unknown):v is LayoutConfig{
 if(!v||typeof v!=="object"||Array.isArray(v))return false
 const c=v as Record<string,unknown>
 return Object.keys(c).length===4&&["compact","standard","relaxed"].includes(String(c.density))&&typeof c.density==="string"&&permutation(c.header,HEADER_IDS)&&permutation(c.footer,FOOTER_IDS)&&typeof c.brand_line==="boolean"
}
export const NAV_ITEMS={
 channels:{to:"/channels",en:"Channels",zh:"频道",key:"nav.channels"},
 premium:{to:"/premium",en:"Telegram Premium",zh:"Telegram Premium",key:"brand.premium"},
 ads:{to:"/ads",en:"Ads",zh:"广告",key:"nav.ads"},
 auctions:{to:"/top-auctions",en:"Top Auctions",zh:"热门拍卖",key:"nav.auctions"},
 about:{to:"/about",en:"About",zh:"关于",key:"nav.about"},
 terms:{to:"/terms",en:"Terms",zh:"条款",key:"nav.terms"},
 privacy:{to:"/privacy",en:"Privacy",zh:"隐私",key:"nav.privacy"},
 support:{to:"/support",en:"Support",zh:"客服",key:"nav.support"}
} as const
export const SPACING={compact:{header:"py-1.5",body:"py-4",footer:"py-2"},standard:{header:"py-2",body:"py-8",footer:"py-4"},relaxed:{header:"py-3",body:"py-10",footer:"py-5"}} as const
export function usePublishedLayout(){
 const [config,setConfig]=useState(DEFAULT_LAYOUT)
 useEffect(()=>{
  let active=true,pending=false
  async function refresh(){
   if(pending)return;pending=true
   try{const {data,error}=await supabase.rpc("v4_public_layout");if(active&&!error&&validLayout(data?.config)){const next=data.config as LayoutConfig;setConfig(previous=>retainUnchangedPublicLayout(previous,next))}}catch{/* bundled fallback */}finally{pending=false}
  }
  void refresh();const id=window.setInterval(()=>{if(!document.hidden)void refresh()},60000)
  return()=>{active=false;window.clearInterval(id)}
 },[])
 return config
}
