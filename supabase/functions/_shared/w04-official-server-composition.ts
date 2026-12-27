// Pinned existing SDK adapters. This module intentionally has no top-level
// connection, environment-secret access or Deno.serve. A future separately
// approved host must supply the dedicated TLS native pools and mount the route.
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Address,Cell} from "npm:@ton/core@0.63.1";
import {createOfficialAdminRuntime,createOfficialReviewRepository,createOfficialVerifierRuntime} from "./w04-official-admin-runtime.mjs";
import {createOfficialGiftLocator} from "./w04-official-gift-locator.mjs";
type NativePool=Parameters<typeof createOfficialReviewRepository>[0]["pool"];
function configHold():never{throw Error("W04_RUNTIME_CONFIG_HOLD")}
function publicAuthKey(key:string){
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return key;
 // Legacy anon JWT only; decoding here is a configuration guard, never
 // user authorization (getUser/getClaims and DB native root remain mandatory).
 try{
  const parts=key.split(".");
  if(parts.length===3&&JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/"))).role==="anon")return key;
 }catch{/* fail closed */}
 return configHold();
}
export function composeOfficialAdmin({projectUrl,publishableKey,pool,allowedOrigins,prepareUpload,preparePublished,enabled=false,phaseOneOnly=false}:{
 projectUrl:string;publishableKey:string;pool:NativePool;allowedOrigins:string[];prepareUpload?:(keys:readonly string[])=>Promise<boolean>;preparePublished?:(item:Readonly<{assetKey:string;expectedVersion:number;operation:string}>)=>Promise<boolean>;enabled?:boolean;phaseOneOnly?:boolean;
}){
 if(enabled!==true)return createOfficialAdminRuntime({enabled:false});
 const url=new URL(projectUrl);
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/")return configHold();
 const auth=createClient(url.origin,publicAuthKey(publishableKey),{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
 const resolveGiftLink=createOfficialGiftLocator({normalizeAddress:(value:string)=>{
  if(Address.isFriendly(value)&&Address.parseFriendly(value).isTestOnly)return configHold();
  return Address.parse(value).toRawString().toLowerCase();
 }});
 return createOfficialAdminRuntime({pool,auth,projectUrl:url.origin,allowedOrigins,prepareUpload,preparePublished,resolveGiftLink,enabled:true,phaseOneOnly});
}
// Separate server process/credentials; not reachable from the admin router.
export function composeOfficialReviewer(pool:NativePool){return createOfficialReviewRepository({pool});}
export function composeOfficialVerifier({pool,tonApiKey,observerBotToken,observerBotId}:{
 pool:NativePool;tonApiKey?:string;observerBotToken?:string;observerBotId?:number;
}){
 return createOfficialVerifierRuntime({pool,tonApiKey,observerBotToken,observerBotId,fetcher:fetch,
  decodeAddress:(boc:string)=>Cell.fromBase64(boc).beginParse().loadAddress().toRawString().toLowerCase()});
}
