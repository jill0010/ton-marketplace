// Review-only Supabase SDK adapter, never invoked by a deployed entrypoint.
import {createClient} from "@supabase/supabase-js";
import type {AuthPorts} from "./auth.ts";
type Reply={data:unknown;error:unknown};
type SdkAuth={getClaims:(jwt:string)=>Promise<Reply>;getUser:(jwt:string)=>Promise<Reply>};
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
export function trustedSdkVerifier(auth:SdkAuth):AuthPorts["verifyJwt"]{
 return async token=>{
  try{
   const verified=await auth.getClaims(token);
   if(verified.error)return null;
   const c=obj(obj(verified.data)?.claims);
   if(!c||typeof c.sub!=="string"||typeof c.session_id!=="string"||typeof c.iss!=="string"||typeof c.role!=="string"||typeof c.exp!=="number"||!(typeof c.aud==="string"||Array.isArray(c.aud)&&c.aud.every(x=>typeof x==="string")))return null;
   const user=await auth.getUser(token);
   if(user.error||obj(obj(user.data)?.user)?.id!==c.sub)return null;
   return {sub:c.sub,session_id:c.session_id,iss:c.iss,role:c.role,exp:c.exp,aud:c.aud as string|string[]};
  }catch{return null}
 };
}
// The operator must supply an independently approved staging URL. No default or fallback.
export function makeSdkVerifier(config:{environment:string;projectUrl:string;approvedStagingUrl:string;publishableKey:string}){
 const u=new URL(config.projectUrl);
 if(config.environment!=="staging"||config.projectUrl!==config.approvedStagingUrl||u.origin!==config.projectUrl||u.protocol!=="https:"||!/^([a-z0-9]{20})\.supabase\.co$/.test(u.hostname)||!config.publishableKey.startsWith("sb_publishable_"))throw Error("R5 staging config rejected");
 const sdk=createClient(config.projectUrl,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return trustedSdkVerifier({getClaims:jwt=>sdk.auth.getClaims(jwt),getUser:jwt=>sdk.auth.getUser(jwt)});
}
