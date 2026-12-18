import {createClient} from "npm:@supabase/supabase-js@2.118.0";
const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com","https://www.freegment.com"]);
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 if(Deno.env.get("V4_OFFCHAIN_CATALOG_ENABLED")!=="true"||Deno.env.get("V4_OFFCHAIN_OBSERVER_ENABLED")!=="true")return reply(200,{success:true,available:false,items:[]});
 try{
  const raw=await req.text();if(raw.length>1024)return reply(413,{success:false});
  const body=JSON.parse(raw);
  const chat=body.chat_id??null,offset=body.offset??0;
  if(chat!==null&&(typeof chat!=="string"||!/^-[1-9][0-9]{0,19}$/.test(chat)))return reply(400,{success:false});
  if(!Number.isInteger(offset)||offset<0||offset>10000)return reply(400,{success:false});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  if(body.manual_username!==undefined){
   if(chat!==null||offset!==0||body.unified===true||body.manual_only===true||typeof body.manual_username!=="string"||!/^[a-z0-9_]{1,32}$/.test(body.manual_username))return reply(400,{success:false});
   const manualDetail=await db.rpc("v4_offchain_manual_detail",{p_username:body.manual_username});
   if(manualDetail.error||!Array.isArray(manualDetail.data)||manualDetail.data.length>1)return reply(503,{success:false});
   return reply(200,{success:true,available:true,manualDetail:true,items:manualDetail.data,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false});
  }
  if(body.unified===true){
   if(chat!==null||body.manual_only===true)return reply(400,{success:false});
   const kind=body.kind??"all",query=body.query??"",sort=body.sort??"recent";
   if(!["all","channel","supergroup","bot"].includes(kind)||typeof query!=="string"||query.length>128||!["recent","price_asc","price_desc"].includes(sort))return reply(400,{success:false});
   const catalog=await db.rpc("v4_offchain_unified_catalog",{p_type:kind,p_query:query,p_sort:sort,p_offset:offset});
   if(catalog.error||!Array.isArray(catalog.data?.items))return reply(503,{success:false});
   return reply(200,{success:true,available:true,unified:true,items:catalog.data.items,total:catalog.data.total,matched:catalog.data.matched,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false});
  }
  if(body.manual_only===true){
   if(chat!==null)return reply(400,{success:false});
   const kind=body.kind??"all",query=body.query??"",sort=body.sort??"recent";
   if(!["all","channel","supergroup","bot"].includes(kind)||typeof query!=="string"||query.length>128||!["recent","price_asc","price_desc"].includes(sort))return reply(400,{success:false});
   const manual=await db.rpc("v4_offchain_manual_catalog",{p_type:kind,p_query:query,p_sort:sort,p_offset:offset});
   if(manual.error||!Array.isArray(manual.data))return reply(503,{success:false});
   return reply(200,{success:true,available:true,manual:true,items:manual.data,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false});
  }
  const r=await db.rpc("v4_offchain_catalog",{p_chat:chat,p_offset:offset});
  if(r.error)return reply(503,{success:false});
  // Only enrich a currently admitted single listing; public details expose only numeric public metadata, not advertising content.
  let items=r.data;
  if(chat!==null&&Array.isArray(items)&&items.length===1){
   try{
    const item=items[0];
    const meta=await db.from("v4_offchain_public_chat_info").select("member_count,fetched_at").eq("chat_id",chat).eq("username",item.username).eq("chat_type",item.chat_type).gte("fetched_at",new Date(Date.now()-1800000).toISOString()).maybeSingle();
    if(!meta.error&&meta.data)items=[{...item,public_info:meta.data}];
   }catch{/* Keep the verified listing usable if optional metadata is unavailable. */}
  }
  return reply(200,{success:true,available:true,items,reservationsEnabled:false,purchaseIntentsEnabled:Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_ENABLED")==="true"&&Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true",paymentEnabled:false});
 }catch{return reply(400,{success:false})}
});

