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
  const r=await db.rpc("v4_offchain_catalog",{p_chat:chat,p_offset:offset});
  if(r.error)return reply(503,{success:false});
  return reply(200,{success:true,available:true,items:r.data,reservationsEnabled:Deno.env.get("V4_OFFCHAIN_RESERVATION_PILOT_ENABLED")==="true",paymentEnabled:false});
 }catch{return reply(400,{success:false})}
});
