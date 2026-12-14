// Public read-only projection, identical on the browser and Pages edge.
export const PUBLIC_CATALOG_SELECT="id,name,type,description,price,currency,image_url,status,delivery_mode,listing_kind,auction_ends_at,created_at";
export function publicCatalogUrl(origin:string){
 const url=new URL("/rest/v1/products",origin);
 url.searchParams.set("select",PUBLIC_CATALOG_SELECT);
 url.searchParams.set("status","eq.listed");
 url.searchParams.set("order","created_at.desc,id.asc");
 return url;
}
export function publicCatalogHeaders(key:string){
 const headers:Record<string,string>={apikey:key,Accept:"application/json"};
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return headers;
 // Never permit a service-role or user token to become a public edge credential.
 const parts=key.split(".");
 if(parts.length!==3)throw Error("Catalog public credential unavailable");
 try{
  const payload=JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/")));
  if(payload.role!=="anon")throw Error("Not an anonymous key");
 }catch{throw Error("Catalog public credential unavailable")}
 headers.Authorization="Bearer "+key;
 return headers;
}
export function validateCatalogRows(value:unknown):unknown[]{
 if(!Array.isArray(value)||value.some(row=>!row||typeof row!=="object"||typeof row.id!=="string"||typeof row.name!=="string"||typeof row.type!=="string"||row.status!=="listed"||typeof row.created_at!=="string"))throw Error("Invalid catalog response");
 return value;
}
export async function requestCatalog(url:string|URL,headers:HeadersInit,timeoutMs:number,fetcher:typeof fetch=fetch,pagesRuntime=false){
 // The browser supports standard cache/redirect options. Older Pages compatibility dates can reject them before issuing a request.
 const edgeHeaders=new Headers(headers);
 if(pagesRuntime)edgeHeaders.set("Cache-Control","no-store");
 const options=pagesRuntime?{method:"GET",headers:edgeHeaders,redirect:"manual" as const,signal:AbortSignal.timeout(timeoutMs),cf:{cacheTtl:-1,cacheEverything:false}}:{method:"GET",headers,credentials:"omit" as const,cache:"no-store" as const,redirect:"error" as const,signal:AbortSignal.timeout(timeoutMs)};
 const response=await fetcher(url,options);
 if(response.redirected||response.type==="opaqueredirect"||(response.status>=300&&response.status<400))throw Error("Catalog redirect rejected");
 if(!response.ok)throw Error("Catalog HTTP "+response.status);
 return validateCatalogRows(await response.json());
}
// One shared request at a time in the caller; two independent network paths.
// The edge path is tried once and a transient failure gets a direct fallback.
// A second direct attempt is limited to transport/server failures.
export async function loadPublicCatalog(origin:string,key:string,edge:boolean,fetcher:typeof fetch=fetch,pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))){
 const headers=publicCatalogHeaders(key),url=publicCatalogUrl(origin);
 if(edge){
  try{return await requestCatalog("/api/catalog",{"Accept":"application/json"},7500,fetcher)}catch{/* independent public path */}
 }
 try{return await requestCatalog(url,headers,10000,fetcher)}
 catch(e){
  if(e instanceof Error&&/^Catalog HTTP 4(?!08|29)/.test(e.message))throw e;
  await pause(400);
  return await requestCatalog(url,headers,10000,fetcher);
 }
}
