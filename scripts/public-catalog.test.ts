import {loadPublicCatalog,publicCatalogHeaders,validateCatalogRows} from "../src/lib/public-catalog-transport.ts";
import {onRequest,handleCatalogRequest} from "../functions/api/catalog.ts";
const key="sb_publishable_test";
const row={id:"1",name:"Example",type:"username",status:"listed",created_at:"2026-12-14"};
const ok=()=>new Response(JSON.stringify([row]),{status:200});
function assert(v:unknown,m:string){if(!v)throw Error(m)}
Deno.test("same origin path is first and no browser auth is forwarded",async()=>{
 const calls:string[]=[];
 const f:typeof fetch=async(url,init)=>{calls.push(String(url));assert((init && "credentials" in init ? init.credentials : undefined)==="omit","credentials");assert(!new Headers((init && "headers" in init ? init.headers as HeadersInit : undefined)).has("apikey"),"browser key sent to edge");return ok()};
 const data=await loadPublicCatalog("https://example.supabase.co",key,true,f);
 assert(calls.join(",")==="/api/catalog"&&data.length===1,"primary failed");
});
Deno.test("missing route, network failure, and successful direct retry",async()=>{
 const calls:string[]=[];
 const f:typeof fetch=async(url,init)=>{calls.push(String(url));if(calls.length===1)return new Response("<html>SPA</html>");if(calls.length===2)throw Error("offline");assert(new Headers((init && "headers" in init ? init.headers as HeadersInit : undefined)).get("apikey")===key,"missing public key");return ok()};
 const rows=await loadPublicCatalog("https://example.supabase.co",key,true,f,async()=>{});
 assert(calls.length===3&&rows.length===1&&calls[2].includes("status=eq.listed"),"fallback failed");
});
Deno.test("public credentials and unexpected response fail closed",()=>{
 for(const key of ["sb_secret_test","x."+btoa(JSON.stringify({role:"service_role"}))+".x"]){
  let rejected=false;try{publicCatalogHeaders(key)}catch{rejected=true}assert(rejected,"private key allowed");
 }
 for(const value of [{},[null],[{...row,status:"sold"}]]){let rejected=false;try{validateCatalogRows(value)}catch{rejected=true}assert(rejected,"bad row accepted")}
 assert(validateCatalogRows([]).length===0,"real empty list");
});
Deno.test("Pages endpoint denies writes, query forwarding and missing config",async()=>{
 for(const [url,method,status] of [["https://freegment.com/api/catalog","POST",405],["https://freegment.com/api/catalog?select=*", "GET",400],["https://freegment.com/api/catalog","GET",503]] as const){
  const r=await onRequest({request:new Request(url,{method}),env:{}});assert(r.status===status,"unexpected route status");
 }
});

Deno.test("catalog missing runtime bindings have distinct errors",async()=>{
 const request=new Request("https://freegment.com/api/catalog");
 const a=await onRequest({request,env:{}});
 const b=await onRequest({request,env:{VITE_SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co"}});
 if(a.status!==503||(await a.json()).error!=="catalog_url_missing"||b.status!==503||(await b.json()).error!=="catalog_key_missing")throw Error("catalog binding diagnosis");
});

Deno.test("Pages catalog uses legacy-compatible uncached manual fetch and refuses redirects",async()=>{
 const env={VITE_SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co",VITE_SUPABASE_PUBLISHABLE_KEY:key};
 const request=new Request("https://freegment.com/api/catalog");
 const calls:string[]=[];
 const compatible:typeof fetch=async(input,init)=>{
  calls.push(String(input));
  assert(!!init&&"redirect" in init&&init.redirect==="manual"&&!("cache" in init),"unsupported Pages fetch options");
  assert(new Headers(init&&"headers" in init?init.headers as HeadersInit:undefined).get("Cache-Control")==="no-store","edge cache policy");
  return ok();
 };
 const r=await handleCatalogRequest(request,env,compatible);
 assert(r.status===200&&calls.length===1&&calls[0].startsWith(env.VITE_SUPABASE_URL+"/rest/v1/products?"),"catalog Pages request");
 const redirectCalls:string[]=[];
 const denied=await handleCatalogRequest(request,env,async(input)=>{redirectCalls.push(String(input));return new Response(null,{status:302,headers:{Location:"https://example.com/forbidden"}})});
 assert(denied.status===503&&redirectCalls.length===1,"catalog redirect denied");
});
