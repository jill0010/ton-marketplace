import {approvedPages,miniAppOrigin,miniAppPages,validBotId,verifyMiniApp} from "./verify.mjs";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin","Access-Control-Allow-Origin":miniAppOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey","Access-Control-Max-Age":"300"};
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers});
const languages=new Set(["en","zh","zh-TW","ru","es","ja","fr","ar"]);
async function boundedJson(request){
 const size=Number(request.headers.get("content-length")??"0");if(!Number.isFinite(size)||size>16384||!request.body)throw Error("size");
 const reader=request.body.getReader();let total=0;const decoder=new TextDecoder("utf-8",{fatal:true});let s="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16384){await reader.cancel();throw Error("size")}s+=decoder.decode(value,{stream:true})}s+=decoder.decode()}finally{reader.releaseLock()}
 return JSON.parse(s);
}
// Exact request shape; no user ID, session JWT, recipient, wallet or arbitrary SQL filter accepted.
export async function handleMiniApp(request,env,fetcher=fetch,now=()=>Math.floor(Date.now()/1000)){
 if(request.headers.get("origin")!==miniAppOrigin)return new Response(null,{status:403,headers:{"Cache-Control":"no-store","Vary":"Origin"}});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return json({error:"method"},405);
 if(new URL(request.url).search||!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")??""))return json({error:"request"},400);
 const pages=approvedPages(env),id=env.V4_OPS_CUSTOMER_MINI_APP_BOT_ID;
 if(!pages.length||!validBotId(id))return json({error:"disabled"},503);
 let body;try{body=await boundedJson(request)}catch{return json({error:"request"},400)}
 if(!body||Array.isArray(body)||typeof body!=="object"||Object.keys(body).length!==3||!Object.hasOwn(body,"initData")||!Object.hasOwn(body,"page")||!Object.hasOwn(body,"offset")||typeof body.initData!=="string"||!miniAppPages.includes(body.page)||!Number.isInteger(body.offset)||body.offset<0||body.offset>180||body.offset%20!==0)return json({error:"request"},400);
 const identity=await verifyMiniApp(body.initData,id,env.V4_OPS_CUSTOMER_BOT_TOKEN,now());
 if(!identity)return json({error:"identity"},401);
 if(!pages.includes(body.page))return json({error:"page_disabled",pages},403);
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)return json({error:"unavailable"},503);
 try{
  // Root-only trial is independent of the existing public Bot/lookup policies.
  const pilot=env.V4_OPS_CUSTOMER_SMART_PILOT_ONLY==="true";
  const r=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_page:body.page,p_offset:body.offset,p_public:!pilot&&env.V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED==="true",p_lookup:!pilot&&env.V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED==="true"}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return json({error:"unavailable"},503);
  const data=await r.json();if(data?.denied===true)return json({error:"page_disabled"},403);if(data?.limited===true)return json({error:"rate"},429);
  if(data?.ready!==true||!Array.isArray(data.rows)||data.rows.length>20||typeof data.more!=="boolean")return json({error:"unavailable"},503);
  if(identity.expiresAt<=now())return json({error:"identity"},401);
  // Project only documented fields again: a later DB change cannot leak an entire row.
  const rows=data.rows.map(row=>{
   if(!row||typeof row.id!=="string"||typeof row.name!=="string"||row.name.length>256||typeof row.status!=="string")throw Error("row");
   const v={id:row.id,name:row.name,status:row.status};
   for(const field of ["category","amount","side","updated","ends"])if(typeof row[field]==="string")v[field]=row[field];
   return v;
  });
  return json({page:body.page,pages,language:languages.has(data.language)?data.language:"en",expiresAt:identity.expiresAt,rows,more:data.more&&body.offset<180});
 }catch{return json({error:"unavailable"},503)}
}
