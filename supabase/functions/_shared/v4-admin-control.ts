import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {controlAllows,type Operation} from "./v4-admin-control-policy.ts";
export async function v4ControlAllows(operation:Operation,kind?:unknown,item?:unknown,anchored=false):Promise<boolean>{
 try{
 const url=Deno.env.get("SUPABASE_URL");
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
 if(!url||!key)return false;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await db.from("v4_admin_controls").select("paused").eq("id",1).single();
 return !error&&!!data&&controlAllows(data.paused,operation,kind,item,anchored);
 }catch{return false;}
}
