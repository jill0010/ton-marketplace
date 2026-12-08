import {createClient} from "npm:@supabase/supabase-js@2.118.0";
export function rateDb(){
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
 if(!url||!key)throw Error("Rate cache configuration unavailable");
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
export async function cachedV4Rate(){
 const {data,error}=await rateDb().from("v4_spot_rate_cache").select("rate_micros,observed_at_epoch").eq("id",1).single();
 const observed=Number(data?.observed_at_epoch),now=Math.floor(Date.now()/1000),micros=String(data?.rate_micros??"");
 if(error||!data||!/^[1-9][0-9]{0,9}$/.test(micros)||BigInt(micros)>1000000000n||!Number.isSafeInteger(observed)||observed>now||observed<now-55||observed>0xffffffff-90)throw Error("Fresh off-chain rate unavailable");
 return {micros,observedAt:observed,expiresAt:observed+90};
}
