import {checkedItem,raw,type Collection} from "./policy.ts";
export const USDT="0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe";
export function units(v:unknown,decimals:number):string|null{
 const s=typeof v==="string"?v:typeof v==="number"&&Number.isSafeInteger(v)?String(v):"";
 if(!/^(0|[1-9][0-9]{0,39})$/.test(s))return null;
 const p=s.padStart(decimals+1,"0"),whole=p.slice(0,-decimals),frac=p.slice(-decimals).replace(/0+$/,"");
 return whole+(frac?"."+frac:"");
}
export function clean(v:unknown,max=120):string|null{
 if(typeof v!=="string")return null;
 const s=v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim().slice(0,max);
 return s||null;
}
export function friendly(address:string):string{
 const a=raw(address);if(!a)return address;
 const bytes=new Uint8Array(36);bytes[0]=0x51;
 for(let i=0;i<32;i++)bytes[i+2]=parseInt(a.slice(2+i*2,4+i*2),16);
 let crc=0;for(const v of bytes.subarray(0,34)){crc^=v<<8;for(let j=0;j<8;j++)crc=((crc&0x8000)?((crc<<1)^0x1021):(crc<<1))&65535}
 bytes[34]=crc>>8;bytes[35]=crc&255;
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
type Json=Record<string,any>;
export function accountBalance(x:Json|null,address:string){
 if(!x||raw(x.address)!==address)return null;
 return {address,display_address:friendly(address),is_wallet:x.is_wallet===true,gram:units(x.balance,9)};
}
export function usdtBalance(x:Json|null){
 // Zero is shown only when the exact official jetton balance is explicitly returned.
 if(!x||raw(x.jetton?.address)!==USDT||Number(x.jetton?.decimals)!==6)return null;
 return units(x.balance,6);
}
export function walletItems(page:unknown,address:string,allow:Collection[],limit=100){
 if(!Array.isArray(page))return null;
 const seen=new Set<string>(),groups:{username:string[];phone_number:string[];gift:string[]}={username:[],phone_number:[],gift:[]};
 const entries:{kind:string;name:string;address:string}[]=[];
 let omitted=0;
 for(const row of page.slice(0,limit)){
  const a=raw(row?.address);if(!a||seen.has(a)||raw(row?.owner?.address)!==address){omitted++;continue}
  seen.add(a);
  const v=checkedItem(row,a,{kind:"nft_address",value:a},allow,new Date().toISOString());
  if(!v)continue;
  const name=clean(v.name,64);if(!name)continue;
  if(v.asset_type==="username"){
   const u=name.replace(/^@/,"").replace(/\.t\.me$/i,"");if(/^[a-zA-Z0-9_]{4,32}$/.test(u)){groups.username.push("@"+u);entries.push({kind:"username",name:"@"+u,address:a})}else omitted++;
  }else if(v.asset_type==="phone_number"){
   const n=name.replace(/[\s-]/g,"");if(/^\+?888[0-9]{8}$/.test(n)){const label="+"+n.replace(/^\+/,"");groups.phone_number.push(label);entries.push({kind:"phone_number",name:label,address:a})}else omitted++;
  }else if(v.asset_type==="gift"){groups.gift.push(name);entries.push({kind:"gift",name,address:a})}
 }
 // A bounded sample is not a total portfolio count; unknown collections are excluded.
 return {groups,entries,scanned:Math.min(page.length,limit),truncated:page.length>=limit,omitted};
}
export function purchaseHistory(payload:Json|null,address:string,now=Date.now()){
 if(!payload||!Array.isArray(payload.events))return null;
 const out:{amount:string;currency:string;at:string;event_id:string}[]=[];
 const seen=new Set<string>();
 for(const ev of payload.events.slice(0,100)){
  if(ev?.in_progress!==false||ev?.is_scam!==false||!Number.isSafeInteger(ev.timestamp)||ev.timestamp<=0||ev.timestamp*1000>now+30000||!Array.isArray(ev.actions)||typeof ev.event_id!=="string"||!/^[a-fA-F0-9]{64}$/.test(ev.event_id))continue;
  const purchases=ev.actions.filter((a:Json)=>a?.type==="NftPurchase"&&a.status==="ok"&&raw(a.NftPurchase?.nft?.address)===address);
  if(purchases.length!==1||seen.has(ev.event_id))continue;
  const p=purchases[0].NftPurchase;
  if(!raw(p.buyer?.address)||!raw(p.seller?.address)||raw(p.buyer.address)===raw(p.seller.address))continue;
  const token=p.amount?.token_name;
  // Current provider events are display-only. Never treat an offer, bid, transfer or price tag as a sale.
  // Only native currency and exact official USDT master are converted.
  const currency=(token==="TON"||token==="GRAM")?"GRAM":raw(p.amount?.jetton?.address)===USDT&&Number(p.amount.jetton.decimals)===6?"USDT":null;
  if(!currency)continue;
  const amount=units(p.amount?.value,currency==="GRAM"?9:6);
  if(!amount||amount==="0")continue;
  seen.add(ev.event_id);out.push({amount,currency,at:new Date(ev.timestamp*1000).toISOString(),event_id:ev.event_id.toLowerCase()});
 }
 return {sales:out.sort((a,b)=>b.at.localeCompare(a.at)).slice(0,5),scanned:Math.min(payload.events.length,100),truncated:payload.events.length>=100||Boolean(payload.next_from)};
}
export function giftAttributes(metadata:Json|null){
 if(!metadata||!Array.isArray(metadata.attributes))return [];
 const names:Record<string,string>={model:"Model",backdrop:"Backdrop",symbol:"Symbol",pattern:"Symbol",quantity:"Quantity"};
 return metadata.attributes.slice(0,50).flatMap((x:Json)=>{
  const label=names[String(x?.trait_type??"").toLowerCase()],value=clean(typeof x?.value==="number"?String(x.value):x?.value,80);
  if(!label||!value)return [];
  const rarity=typeof x.rarity_per_mille==="number"&&Number.isFinite(x.rarity_per_mille)&&x.rarity_per_mille>=0&&x.rarity_per_mille<=1000?String(x.rarity_per_mille/10)+"%":null;
  return [{label,value,rarity}];
 }).slice(0,8);
}
function textOnly(s:string){
 return clean(s.replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g," ").replace(/\s+/g," "),120);
}
export function parseGiftPage(html:string,slug:string){
 // Only recognize Telegram's collectible table, never generic profiles or owner identity.
 const table=html.match(/<table\b[^>]*class=["'][^"']*\btgme_gift_table\b[^"']*["'][^>]*>([\s\S]*?)<\/table>/i);
 if(!table)return null;
 const titleTag=(html.match(/<meta\b[^>]*property=["']og:title["'][^>]*>/i)??[])[0];
 const title=textOnly(titleTag?.match(/content=["']([^"']*)["']/i)?.[1]??"");
 const number=slug.match(/-([1-9][0-9]{0,11})$/)?.[1];
 if(!title||!number||!new RegExp("#\\s*"+number+"(?:\\D|$)").test(title))return null;
 const titleSlug=title.split("#")[0].replace(/[^a-zA-Z0-9]/g,"").toLowerCase();
 if(titleSlug!==slug.slice(0,slug.lastIndexOf("-")).toLowerCase())return null;
 const labels:Record<string,string>={model:"Model",backdrop:"Backdrop",symbol:"Symbol",quantity:"Quantity"};
 const attributes=[];
 for(const tr of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const k=textOnly(tr[1].match(/<th\b[^>]*>([\s\S]*?)<\/th>/i)?.[1]??"");
  const val=tr[1].match(/<td\b[^>]*>([\s\S]*?)<\/td>/i)?.[1]??"";
  const label=labels[(k??"").toLowerCase()];if(!label)continue;
  const mark=val.match(/<mark\b[^>]*>([\s\S]*?)<\/mark>/i);
  const rarity=mark?textOnly(mark[1]):null;
  const value=textOnly(val.replace(/<mark\b[^>]*>[\s\S]*?<\/mark>/gi,""));
  if(value)attributes.push({label,value,rarity:rarity&&/^\d{1,3}(?:\.\d+)?%$/.test(rarity)?rarity:null});
 }
 if(!attributes.some(x=>x.label==="Model"))return null;
 return {status:"gift_public",name:title,slug,number,attributes,source:"Telegram public page",observed_at:new Date().toISOString()};
}
export async function publicGift(slug:string){
 const url="https://t.me/nft/"+encodeURIComponent(slug);
 const r=await fetch(url,{redirect:"error",headers:{"Accept":"text/html","Accept-Language":"en","User-Agent":"Mozilla/5.0"},signal:AbortSignal.timeout(9000)});
 if(!r.ok||!r.body)return null;
 const reader=r.body.getReader(),decoder=new TextDecoder();let size=0,html="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1000000)return null;html+=decoder.decode(value,{stream:true})}html+=decoder.decode();return parseGiftPage(html,slug)}finally{await reader.cancel().catch(()=>{})}
}
type Get=(path:string)=>Promise<any>;
export async function walletOverview(get:Get,address:string,allow:Collection[],knownAccount?:Json|null){
 const safe=async(path:string)=>{try{return await get(path)}catch{return null}};
 const base=knownAccount??await safe("/v2/accounts/"+encodeURIComponent(address));
 const account=accountBalance(base,address);if(!account)return null;
 const jetton=await safe("/v2/accounts/"+encodeURIComponent(address)+"/jettons/"+encodeURIComponent(USDT));
 const rows:Json[]=[];let complete=false;
 for(let offset=0;offset<1000;offset+=100){
  const page=await safe("/v2/accounts/"+encodeURIComponent(address)+"/nfts?limit=100&offset="+offset+"&indirect_ownership=false");
  if(!Array.isArray(page?.nft_items)||page.nft_items.length>100)break;
  rows.push(...page.nft_items);
  if(page.nft_items.length<100){complete=true;break}
 }
 const items=rows.length||complete?walletItems(rows,address,allow,1000):null;
 return {...account,usdt:usdtBalance(jetton),items:items?{...items,truncated:!complete,complete:complete&&!items.omitted}:null,observed_at:new Date().toISOString()};
}

export async function nftSaleHistory(get:Get,address:string,maxPages=3){
 const sales=new Map<string,{amount:string;currency:string;at:string;event_id:string}>();
 let scanned=0,complete=false,received=false,cursor="";
 const seen=new Set<string>();
 for(let page=0;page<maxPages;page++){
  let data:Json|null;try{data=await get("/v2/nfts/"+encodeURIComponent(address)+"/history?limit=100"+(cursor?"&before_lt="+cursor:""))}catch{break}
  const h=purchaseHistory(data,address);if(!h)break;
  received=true;scanned+=h.scanned;for(const s of h.sales)sales.set(s.event_id,s);
  const next=data?.next_from;
  if(!next){complete=true;break}
  if(!(typeof next==="number"&&Number.isSafeInteger(next)&&next>0)&&!(typeof next==="string"&&/^[1-9][0-9]{0,19}$/.test(next)))break;
  cursor=String(next);if(seen.has(cursor))break;seen.add(cursor);
  if(sales.size>=5)break;
 }
 return received?{sales:[...sales.values()].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,5),scanned,truncated:!complete}:null;
}
