import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { rawAddress, publicAddress, fragmentFields, giftSlug, slugFromTitle, identityMatches, telegramFields, type HistoryRow } from "./parse.ts";

type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj=>v&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const PAGE=5;
const cache=new Map<string,{until:number; value:unknown}>();
const pending=new Map<string,Promise<unknown>>();
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function read(url:string,headers:Record<string,string>={}):Promise<string>{
  const res=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error("upstream unavailable");
  if(Number(res.headers.get("content-length")??0)>2_000_000)throw Error("too large");
  const reader=res.body?.getReader();if(!reader)throw Error("empty response");
  const decoder=new TextDecoder();let size=0,out="";
  try {for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2_000_000)throw Error("too large");out+=decoder.decode(value,{stream:true});}return out+decoder.decode();}
  finally{await reader.cancel().catch(()=>{});}
}
async function json(url:string,headers:Record<string,string>={}):Promise<Obj>{return obj(JSON.parse(await read(url,headers)));}
async function cached<T>(key:string,ttl:number,run:()=>Promise<T>):Promise<T>{
  const hit=cache.get(key);if(hit&&hit.until>Date.now())return hit.value as T;
  const inflight=pending.get(key);if(inflight)return inflight as Promise<T>;
  if(pending.size>=32)throw Error("busy");
  const task=run().then(v=>{if(cache.size>=256){const first=cache.keys().next().value;if(first!==undefined)cache.delete(first);}cache.set(key,{until:Date.now()+ttl,value:v});return v;}).finally(()=>pending.delete(key));
  pending.set(key,task);return task;
}
const safe=async<T>(run:()=>Promise<T>):Promise<T|null>=>{try{return await run();}catch{return null;}};
const tonHeaders=():Record<string,string>=>{const key=Deno.env.get("TONCENTER_API_KEY");return key?{"X-API-Key":key}:{};};
const tonapiHeaders=():Record<string,string>=>{const key=Deno.env.get("TONAPI_API_KEY");return key?{Authorization:"Bearer "+key}:{};};
async function priceFor(trace:unknown,nft:string,buyer:string):Promise<string|null>{
  if(typeof trace!=="string"||!(/^[a-f0-9]{64}$/i.test(trace)||/^[A-Za-z0-9+/_-]{43}=?$/.test(trace)))return null;
  if(trace.length!==64){try{trace=Array.from(atob(trace.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0).toString(16).padStart(2,"0")).join("");}catch{return null;}}
  const event=await cached("event:"+trace,300_000,()=>json("https://tonapi.io/v2/events/"+trace,tonapiHeaders()));
  if(event.in_progress!==false||event.is_scam!==false)return null;
  const matches=arr(event.actions).map(obj).filter(a=>a.type==="NftPurchase"&&a.status==="ok").map(a=>obj(a.NftPurchase))
    .filter(a=>rawAddress(obj(a.nft).address)===nft&&rawAddress(obj(a.buyer).address)===buyer);
  if(matches.length!==1)return null;
  const p=obj(matches[0].amount), value=p.value;
  if(!["native","TON","GRAM","ton","gram"].includes(String(p.currency_type))||p.decimals!==9||typeof value!=="string"||!/^[1-9]\d{0,29}$/.test(value))return null;
  const n=BigInt(value);const fraction=(n%1_000_000_000n).toString().padStart(9,"0").replace(/0+$/,"");
  return (n/1_000_000_000n).toString()+(fraction?"."+fraction:"");
}
async function chainHistory(nft:string,offset:number){
  const query=new URLSearchParams({item_address:nft,sort:"desc",limit:String(PAGE),offset:String(offset)});
  const payload=await json("https://toncenter.com/api/v3/nft/transfers?"+query,tonHeaders());
  if(!Array.isArray(payload.nft_transfers))throw Error("invalid history");
  const records=payload.nft_transfers.map(obj);
  const rows=(await Promise.all(records.map(async(row):Promise<HistoryRow|null>=>{
    const address=rawAddress(row.new_owner),id=row.transaction_hash,stamp=row.transaction_now;
    if(row.transaction_aborted!==false||rawAddress(row.nft_address)!==nft||!address||typeof id!=="string"||!id||typeof stamp!=="number"||!Number.isSafeInteger(stamp)||stamp<=0)return null;
    const amount=await safe(()=>priceFor(row.trace_id??row.transaction_hash,nft,address));
    return {id,address,timestamp:stamp,dateLabel:null,amount,kind:amount?"sale":"transfer",source:"toncenter"};
  }))).filter((v):v is HistoryRow=>v!==null);
  return {rows,nextOffset:records.length===PAGE&&offset<995?offset+PAGE:null};
}
async function indexedNft(address:string){
  const p=await json("https://tonapi.io/v2/nfts/"+encodeURIComponent(address),tonapiHeaders());
  const nft=rawAddress(p.address);
  if(!nft||(rawAddress(address)&&nft!==rawAddress(address)))throw Error("address mismatch");
  const metadata=obj(p.metadata), name=typeof metadata.name==="string"?metadata.name:"";
  return {nft,owner:publicAddress(obj(p.owner).address),slug:slugFromTitle(name),verified:p.verified===true,
    uri:typeof metadata.uri==="string"?metadata.uri:null};
}
async function centerOwner(nft:string){
  const p=await json("https://toncenter.com/api/v3/nft/items?"+new URLSearchParams({address:nft,limit:"1"}),tonHeaders());
  const row=arr(p.nft_items).map(obj).find(r=>rawAddress(r.address)===nft&&r.init===true);
  return publicAddress(row?.owner_address);
}
async function telegramFor(slug:string){
  const headers={"Accept":"text/html,application/xhtml+xml","Accept-Language":"en","User-Agent":"Mozilla/5.0 (compatible; TONMarketplace/1.0)"};
  const attempts=[...new Set([slug,slug.toLowerCase()])];
  for(const s of attempts){
    try{return telegramFields(await read("https://t.me/nft/"+s,headers),slug);}catch{/* try canonical case */}
  }
  throw Error("telegram gift unavailable");
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:cors,status:204});
  if(req.method!=="POST")return reply({error:"METHOD_NOT_ALLOWED"},405);
  try{
    const body=obj(await req.json().catch(()=>null)), id=body.productId,offset=body.offset??0;
    if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,80}$/.test(id)||typeof offset!=="number"||!Number.isInteger(offset)||offset<0||offset>995||offset%PAGE!==0)return reply({error:"INVALID_REQUEST"},400);
    const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
    if(!url||!key)return reply({error:"CONFIG_UNAVAILABLE"},503);
    // Public catalog RLS is the authorization boundary. Never use service_role.
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await db.from("products").select("id,name,type,status,delivery_mode,image_url,nft_item_address,product_metadata").eq("id",id).eq("type","gift").in("status",["listed","sold"]).maybeSingle();
    if(error)return reply({error:"CATALOG_UNAVAILABLE"},503);
    if(!data)return reply({error:"GIFT_NOT_FOUND"},404);
    const metadata=obj(data.product_metadata);
    let nft=rawAddress(data.nft_item_address);
    let slug=giftSlug(metadata,String(data.name),data.image_url,!!nft);
    let indexed=nft?await safe(()=>cached("nft:"+nft,60_000,()=>indexedNft(nft!))):null;
    if(indexed?.slug&&(!slug||indexed.slug.toLowerCase()===slug.toLowerCase()))slug=indexed.slug;
    const titleSlug=slugFromTitle(String(data.name));
    const telegramSlug=slug&&titleSlug&&titleSlug.toLowerCase()===slug.toLowerCase()?titleSlug:slug;
    const headers={"Accept":"text/html","Accept-Language":"en","User-Agent":"Mozilla/5.0"};
    const [telegram,fragment]=await Promise.all([
      telegramSlug?safe(()=>cached("telegram:"+telegramSlug,60_000,()=>telegramFor(telegramSlug))):null,
      slug?safe(()=>cached("fragment:"+slug!.toLowerCase(),120_000,async()=>{
        const html=await read("https://fragment.com/gift/"+slug!.toLowerCase(),headers);
        if(!identityMatches(html,slug!))throw Error("fragment gift identity mismatch");
        return fragmentFields(html);
      })):null
    ]);
    // Manual listings can be resolved only via an explicit public NFT link
    // whose indexed metadata confirms the exact collectible identity.
    if(!nft&&telegram?.nftAddress&&slug){
      const candidate=await safe(()=>cached("nft:"+telegram.nftAddress,60_000,()=>indexedNft(telegram.nftAddress!)));
      if(candidate?.verified&&candidate.slug?.toLowerCase()===slug.toLowerCase()){nft=candidate.nft;indexed=candidate;}
    }
    const [fallbackOwner,chain]=await Promise.all([
      nft&&!indexed?.owner?safe(()=>cached("center-owner:"+nft,60_000,()=>centerOwner(nft!))):null,
      nft?safe(()=>cached("history:"+nft+":"+offset,60_000,()=>chainHistory(nft!,offset))):null
    ]);
    const chainOwner=indexed?.owner??fallbackOwner;
    const fragmentHistory=fragment?.history??[];
    const rows=chain?.rows??fragmentHistory.slice(offset,offset+PAGE);
    const nextOffset=chain?chain.nextOffset:fragmentHistory.length>offset+PAGE?offset+PAGE:null;
    const owner=chainOwner??telegram?.owner??fragment?.owner??null;
    const ownerAddress=chainOwner??telegram?.ownerAddress??fragment?.owner??null;
    const ownerSource=chainOwner?(indexed?.owner?"tonapi":"toncenter"):telegram?.owner?"telegram":fragment?.owner?"fragment":null;
    const hasHistory=!!chain||fragmentHistory.length>0;
    return reply({owner,ownerAddress,ownerSource,issued:telegram?.issued??fragment?.issued??null,
      attributes:telegram?.attributes??{},nftAddress:nft,
      history:rows,nextOffset,historyStatus:hasHistory?"available":!nft&&telegram?"no_public_chain":"unavailable",
      historySource:chain?"toncenter":fragmentHistory.length?"fragment":null,
      fragmentUrl:slug?"https://fragment.com/gift/"+slug.toLowerCase():null,observedAt:new Date().toISOString()});
  }catch{return reply({error:"GIFT_DETAILS_UNAVAILABLE"},503);}
});
