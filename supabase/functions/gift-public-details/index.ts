import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { rawAddress, publicAddress, issuedFrom, fragmentFields, giftSlug, type HistoryRow } from "./parse.ts";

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
  if(typeof trace!=="string"||!/^[a-f0-9]{64}$/i.test(trace))return null;
  const event=await cached("event:"+trace,300_000,()=>json("https://tonapi.io/v2/events/"+trace,tonapiHeaders()));
  if(event.in_progress!==false||event.is_scam!==false)return null;
  const matches=arr(event.actions).map(obj).filter(a=>a.type==="NftPurchase"&&a.status==="ok").map(a=>obj(a.NftPurchase))
    .filter(a=>rawAddress(obj(a.nft).address)===nft&&rawAddress(obj(a.buyer).address)===buyer);
  if(matches.length!==1)return null;
  const p=obj(matches[0].amount), value=p.value;
  if(!["TON","GRAM","ton","gram"].includes(String(p.currency_type))||p.decimals!==9||typeof value!=="string"||!/^[1-9]\d{0,29}$/.test(value))return null;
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
    const amount=await safe(()=>priceFor(row.trace_id,nft,address));
    return {id,address,timestamp:stamp,dateLabel:null,amount,kind:amount?"sale":"transfer",source:"toncenter"};
  }))).filter((v):v is HistoryRow=>v!==null);
  return {rows,nextOffset:records.length===PAGE&&offset<995?offset+PAGE:null};
}
async function ownerFor(nft:string){
  const p=await json("https://tonapi.io/v2/nfts/"+encodeURIComponent(nft),tonapiHeaders());
  if(rawAddress(p.address)!==nft)throw Error("address mismatch");
  return publicAddress(obj(p.owner).address);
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
    const nft=rawAddress(data.nft_item_address), slug=giftSlug(obj(data.product_metadata),String(data.name),data.image_url,!!nft);
    const headers={"Accept":"text/html","Accept-Language":"en","User-Agent":"Mozilla/5.0"};
    const fragment=slug?await safe(()=>cached("fragment:"+slug,120_000,async()=>fragmentFields(await read("https://fragment.com/gift/"+slug,headers)))):null;
    const [chainOwner,telegramIssued,chain]=await Promise.all([
      nft?safe(()=>cached("owner:"+nft,60_000,()=>ownerFor(nft))):null,
      slug?safe(()=>cached("issued:"+slug,600_000,async()=>issuedFrom(await read("https://t.me/nft/"+slug,headers)))):null,
      nft?safe(()=>cached("history:"+nft+":"+offset,60_000,()=>chainHistory(nft,offset))):null
    ]);
    const rows=chain?.rows??(!nft?fragment?.history.slice(offset,offset+PAGE):null)??[];
    const nextOffset=chain?chain.nextOffset:!nft&&fragment&&fragment.history.length>offset+PAGE?offset+PAGE:null;
    const owner=chainOwner??(!nft?fragment?.owner:null)??null;
    return reply({owner,ownerSource:chainOwner?"tonapi":owner?"fragment":null,issued:telegramIssued??fragment?.issued??null,
      history:rows,nextOffset,historyStatus:chain?"available":!nft&&fragment&&fragment.history.length?"available":"unavailable",
      historySource:chain?"toncenter":!nft&&fragment?.history.length?"fragment":null,
      fragmentUrl:slug?"https://fragment.com/gift/"+slug:null,observedAt:new Date().toISOString()});
  }catch{return reply({error:"GIFT_DETAILS_UNAVAILABLE"},503);}
});
