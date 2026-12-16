import {customerBotId,miniAppOrigin,miniAppPages,verifyMiniApp} from "./verify.mjs";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin","Access-Control-Allow-Origin":miniAppOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey","Access-Control-Max-Age":"300"};
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers});
const discoveryPages=new Set(["marketplace","auctions"]);
const categories=new Set(["all","username","number","gift"]);
const browseCategories=new Set(["username","number","gift","offchain"]);
const browseSorts=new Set(["popular","price_asc","price_desc","newest","ending"]);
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
 let body;try{body=await boundedJson(request)}catch{return json({error:"request"},400)}
 if(!body||Array.isArray(body)||typeof body!=="object"||(Object.keys(body).length!==3&&!(Object.keys(body).length===4&&(Object.hasOwn(body,"filters")||Object.hasOwn(body,"catalog"))))||!Object.hasOwn(body,"initData")||!Object.hasOwn(body,"page")||!Object.hasOwn(body,"offset")||typeof body.initData!=="string"||!miniAppPages.includes(body.page)||!Number.isInteger(body.offset)||body.offset<0||body.offset>180||body.offset%20!==0)return json({error:"request"},400);
 const filters=body.filters;
 const filtered=Object.hasOwn(body,"filters");
 if(filtered&&(!discoveryPages.has(body.page)||!filters||Array.isArray(filters)||typeof filters!=="object"||Object.keys(filters).length!==2||!Object.hasOwn(filters,"query")||!Object.hasOwn(filters,"category")||typeof filters.query!=="string"||Array.from(filters.query).length>100||filters.query!==filters.query.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(filters.query)||!categories.has(filters.category)))return json({error:"request"},400);
 const browsing=Object.hasOwn(body,"catalog"),catalog=body.catalog;
 if(browsing&&(body.page!=="marketplace"||!catalog||Array.isArray(catalog)||typeof catalog!=="object"||Object.keys(catalog).length!==4||!["category","query","listing","sort"].every(k=>Object.hasOwn(catalog,k))||!browseCategories.has(catalog.category)||typeof catalog.query!=="string"||Array.from(catalog.query).length>100||catalog.query!==catalog.query.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(catalog.query)||!browseSorts.has(catalog.sort)||(catalog.category==="offchain"?(!["all","channel","supergroup"].includes(catalog.listing)||catalog.sort==="ending"):!["all","fixed","auction"].includes(catalog.listing))))return json({error:"request"},400);
 const identity=await verifyMiniApp(body.initData,customerBotId,env.V4_OPS_CUSTOMER_BOT_TOKEN,now());
 if(!identity)return json({error:"identity"},401);
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)return json({error:"unavailable"},503);
 try{
  // Verify identity before any DB work. Release mode/allowlist is enforced within
  // this same RPC; obsolete Edge env flags cannot accidentally open the trial.
  const rpc=browsing?"v4_ops_customer_mini_app_browse":filtered?"v4_ops_customer_mini_app_discover":"v4_ops_customer_mini_app_release";
  const r=await fetcher(url+"/rest/v1/rpc/"+rpc,{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(browsing?{p_id:identity.id,p_category:catalog.category,p_query:catalog.query,p_listing:catalog.listing,p_sort:catalog.sort,p_offset:body.offset,p_offchain_enabled:env.V4_OFFCHAIN_CATALOG_ENABLED==="true"&&env.V4_OFFCHAIN_OBSERVER_ENABLED==="true"}:{p_id:identity.id,p_page:body.page,p_offset:body.offset,...(filtered?{p_query:filters.query,p_category:filters.category}:{})}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return json({error:"unavailable"},503);
  const data=await r.json();if(data?.disabled===true)return json({error:"disabled"},503);if(data?.denied===true)return json({error:"page_disabled"},403);if(data?.limited===true)return json({error:"rate"},429);
  if(data?.ready!==true||!Array.isArray(data.rows)||data.rows.length>20||typeof data.more!=="boolean")return json({error:"unavailable"},503);
  const pages=data.pages;
  if(!Array.isArray(pages)||pages.length<1||pages.length>miniAppPages.length||new Set(pages).size!==pages.length||!pages.every(p=>miniAppPages.includes(p))||!pages.includes(body.page))return json({error:"unavailable"},503);
  if(browsing&&(data.catalogNavigation!==true||typeof data.catalogClosed!=="boolean"||data.catalogClosed&&(catalog.category!=="offchain"||data.rows.length!==0||data.more)))return json({error:"unavailable"},503);
  if(filtered&&data.discovery!==true)return json({error:"unavailable"},503);
  if(identity.expiresAt<=now())return json({error:"identity"},401);
  // Project only documented fields again: a later DB change cannot leak an entire row.
  const rows=data.rows.map(row=>{
   if(!row||typeof row.id!=="string"||typeof row.name!=="string"||row.name.length>256||typeof row.status!=="string")throw Error("row");
   const v={id:row.id,name:row.name,status:row.status};
   for(const field of ["category","amount","side","updated","ends"])if(typeof row[field]==="string")v[field]=row[field];
   return v;
  });
  return json({page:body.page,pages,language:languages.has(data.language)?data.language:"en",expiresAt:identity.expiresAt,rows,more:data.more&&body.offset<180,...(discoveryPages.has(body.page)&&data.discovery===true?{discovery:true}:{}),...(pages.includes("marketplace")&&data.catalogNavigation===true?{catalogNavigation:true}:{}),...(browsing?{catalogClosed:data.catalogClosed,catalog}: {})});
 }catch{return json({error:"unavailable"},503)}
}
