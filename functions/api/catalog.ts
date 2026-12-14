import {publicCatalogHeaders,publicCatalogUrl,requestCatalog} from "../../src/lib/public-catalog-transport.ts";
type Env={VITE_SUPABASE_URL?:string;VITE_SUPABASE_PUBLISHABLE_KEY?:string};
function json(value:unknown,status=200){
 return new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
// No client-supplied upstream, filters, identity, credentials, or write methods.
export async function handleCatalogRequest(request:Request,env:Env,fetcher:typeof fetch=fetch){
 if(request.method!=="GET")return new Response(null,{status:405,headers:{Allow:"GET","Cache-Control":"no-store"}});
 if(new URL(request.url).search)return json({error:"invalid_request"},400);
 if(!env.VITE_SUPABASE_URL)return json({error:"catalog_url_missing"},503);
 if(!env.VITE_SUPABASE_PUBLISHABLE_KEY)return json({error:"catalog_key_missing"},503);
 let stage="catalog_url_invalid";
 try{
  const origin=new URL(env.VITE_SUPABASE_URL??"");
  if(origin.origin!=="https://qmvvlkierfiogituccbo.supabase.co"||origin.username||origin.password||origin.search||origin.hash)throw Error("Invalid catalog origin");
  stage="catalog_key_invalid";
  const headers=publicCatalogHeaders(env.VITE_SUPABASE_PUBLISHABLE_KEY??"");
  stage="catalog_upstream_unavailable";
  const rows=await requestCatalog(publicCatalogUrl(origin.origin),headers,6000,fetcher,true);
  return json(rows);
 }catch{return json({error:stage},503)}
}

export async function onRequest({request,env}:{request:Request;env:Env}){return handleCatalogRequest(request,env);}
