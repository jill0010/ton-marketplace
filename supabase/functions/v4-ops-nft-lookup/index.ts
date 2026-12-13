import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {checkedItem,raw,validQuery,type Collection} from "./policy.ts";
const response=(status:number,data:unknown)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method!=="POST")return response(405,{status:"unavailable"});
 try{
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),apiKey=Deno.env.get("TONAPI_KEY");
 // This service is invoked exclusively by the existing legacy service-role VPS worker.
 if(!key||!url||req.headers.get("authorization")!=="Bearer "+key)return response(403,{status:"denied"});
 const text=await req.text();if(text.length>2048)return response(400,{status:"unavailable"});
 const b=JSON.parse(text);if(typeof b.id!=="string"||!/^[1-9][0-9]{0,19}$/.test(b.id)||!validQuery(b.query))return response(400,{status:"unavailable"});
 const q=b.query;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const ctx=await db.rpc("v4_ops_customer_poll_context",{p_id:b.id});if(ctx.error||!ctx.data)return response(403,{status:"denied"});
 if(!apiKey)return response(200,{status:"unavailable"});
 const allow=await db.from("telegram_nft_collection_allowlist").select("asset_type,collection_address,network,enabled").eq("enabled",true).eq("network","-239");
 if(allow.error||!Array.isArray(allow.data))return response(200,{status:"unavailable"});
 const get=async(path:string)=>{
  const r=await fetch("https://tonapi.io"+path,{redirect:"error",headers:{Accept:"application/json",Authorization:"Bearer "+apiKey},signal:AbortSignal.timeout(9000)});
  if(r.status===404)return null;if(!r.ok)throw Error("provider");
  return await r.json();
 };
 let address=q.kind==="nft_address"?raw(q.value):null;
 if(q.kind!=="nft_address"){
  const idx=await db.rpc("v4_ops_customer_index_lookup",{p_id:b.id,p_kind:q.kind,p_value:q.value});
  if(idx.error)return response(200,{status:"unavailable"});
  if(Array.isArray(idx.data)&&idx.data.length===1)address=raw(idx.data[0]?.nft_address);
  if(q.kind==="username"){
   // Telegram collectible usernames resolve to .t.me domain NFT contracts.
   const d=await get("/v2/dns/"+encodeURIComponent(q.value+".t.me"));
   const resolved=raw(d?.nft_item?.address??d?.item?.address);
   if(resolved&&address&&resolved!==address)return response(200,{status:"ambiguous"});
   if(resolved)address=resolved;
  }
 }
 if(!address)return response(200,{status:"no_match"});
 const item=await get("/v2/nfts/"+encodeURIComponent(address));
 if(!item)return response(200,{status:"no_match"});
 const result=checkedItem(item,address,q,allow.data as Collection[],new Date().toISOString());
 if(!result)return response(200,{status:"unverified"});
 const again=await db.rpc("v4_ops_customer_poll_context",{p_id:b.id});if(again.error||!again.data)return response(403,{status:"denied"});
 return response(200,result);
 }catch{return response(200,{status:"unavailable"})}
});
