import {copy} from "./freegment-customer-copy.mjs";
import {menuWords} from "./freegment-smart-menu.mjs";
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const raw=/^0:[a-f0-9]{64}$/;
// The caller already validated the provider observation and rechecks the private lookup grant before send.
// Only share a verified public catalog card, never the user's wallet, owner address or portfolio.
export async function nftShortcutRows(result,query,lang,options,rpc){
 if(!result||!query)return [];
 const rows=[],c=k=>copy(lang,k);
 if(result.status==="gift_public"&&query.kind==="gift"&&result.slug===query.value&&/^[a-z0-9]{1,64}-[1-9][0-9]{0,11}$/.test(result.slug)){
  rows.push([{text:c("detail"),url:"https://t.me/nft/"+result.slug}]);
 }else if(result.status==="observed"&&raw.test(result.nft_address??"")&&
 ((query.kind==="nft_address"&&query.value===result.nft_address)||
 (query.kind==="username"&&result.asset_type==="username"&&String(result.name).replace(/^@/,"").toLowerCase()===query.value)||
 (query.kind==="phone_number"&&result.asset_type==="phone_number"&&String(result.name).replace(/\D/g,"")===query.value))){
  try{
   const target=await rpc("v4_ops_customer_nft_shortcuts",{p_nft:result.nft_address});
   if(target&&uuid.test(target.id??"")&&["product","auction"].includes(target.source)){
    const buttons=[{text:c("detail"),url:"https://freegment.com/"+target.source+"/"+target.id}];
    if(options.alerts)buttons.push({text:c("subscribe"),url:"https://t.me/FgmtBot?start="+(target.source==="auction"?"auction_watch_":"watch_")+target.id});
    if(options.inline&&target.source==="product"){
     try{
      const events=await rpc("v4_ops_customer_market",{p_filter:"",p_product:target.id,p_owner:null});
      if(Array.isArray(events)&&events.some(e=>e?.id===target.id&&e.kind==="listing"))buttons.push({text:c("share"),switch_inline_query:target.id});
     }catch{}
    }
    rows.push(buttons);
   }
  }catch{}
 }
 if(rows.length&&options.support)rows.push([{text:menuWords(lang)[4],url:"https://t.me/FgmtBot?start=support"}]);
 return rows;
}
