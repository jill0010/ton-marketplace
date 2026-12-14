import {publicCatalogHeaders,publicCatalogUrl,requestCatalog} from "../../src/lib/public-catalog-transport.ts";
type Env={VITE_SUPABASE_URL?:string;VITE_SUPABASE_PUBLISHABLE_KEY?:string};
function json(value:unknown,status=200){
 return new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
// No client-supplied upstream, filters, identity, credentials, or write methods.
export async function onRequest({request,env}:{request:Request;env:Env}){
 if(request.method!=="GET")return new Response(null,{status:405,headers:{Allow:"GET","Cache-Control":"no-store"}});
 if(new URL(request.url).search)return json({error:"invalid_request"},400);
 try{
  const origin=new URL(env.VITE_SUPABASE_URL??"");
  if(origin.origin!=="https://qmvvlkierfiogituccbo.supabase.co"||origin.username||origin.password||origin.search||origin.hash)throw Error("Invalid catalog origin");
  const rows=await requestCatalog(publicCatalogUrl(origin.origin),publicCatalogHeaders(env.VITE_SUPABASE_PUBLISHABLE_KEY??""),6000);
  return json(rows);
 }catch{return json({error:"catalog_unavailable"},503)}
}
